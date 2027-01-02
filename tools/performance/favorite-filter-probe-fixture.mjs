import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

// Actual AG320 + AG340 source with explicitly simulated data ports. No sockets.
const [checkout, dependencies] = process.argv.slice(2);
if (!checkout || !dependencies)
  throw Error("usage: node fixture.mjs checkout temporary-dependencies");
const repo = resolve(checkout),
  depRoot = resolve(dependencies);
const requireDependency = createRequire(join(depRoot, "package.json"));
const { build } = requireDependency("esbuild");
const dir = await mkdtemp(join(tmpdir(), "ag340-probe-"));
const src = join(dir, "src");
const moduleMocks = {
  "utils.mjs":
    'export const ContainerRegistrationKeys={QUERY:"query"};export const Modules={REGION:"region",TAX:"tax"};export const PriceListStatus={ACTIVE:"active"};export const PriceListType={SALE:"sale"};',
  "core.mjs": `const run=name=>()=>({run:args=>globalThis.__ag340[name](args)});
 export const createRegionsWorkflow=run("createRegion"),createTaxRegionsWorkflow=run("createTax"),deletePriceListsWorkflow=run("deleteSale"),deleteRegionsWorkflow=run("deleteRegion"),deleteTaxRegionsWorkflow=run("deleteTax");`,
  "mercur.mjs": `const run=name=>()=>({run:args=>globalThis.__ag340[name](args)});
 export const createSellerPriceListsWorkflow=run("createSale"),updateOffersWorkflow=run("updateOffers");`,
  "inventory.mjs": `export async function readInventoryPage(context,ports,query){
   if(query.q.includes("B2-COMMON"))return {matchedRecords:0,groups:[],totals:{physical:0},complete:true};
   if(!context.permissions.products)return {complete:true,groups:[{rows:[{inventoryItemId:"inventory-fixture",fact:{}}]}],totals:{physical:25}};
   return {complete:true,groups:[{rows:[{inventoryItemId:"inventory-fixture",fact:{productId:"prod-priced",price:40}}]}],totals:{physical:25,value:1000}};
 }`,
};
try {
  await mkdir(src);
  for (const file of ["verify-favorite-product-filter.ts", "verify-offer-projection-context.ts"])
    await copyFile(join(repo, "apps/commerce-api/src/scripts", file), join(src, file));
  for (const [name, value] of Object.entries(moduleMocks)) await writeFile(join(src, name), value);
  const outfile = join(dir, "bundle.cjs");
  await build({
    absWorkingDir: dir,
    entryPoints: [join(src, "verify-offer-projection-context.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    plugins: [
      {
        name: "fixture-ports",
        setup(b) {
          b.onResolve({ filter: /inventory-page-reader$/ }, () => ({
            path: join(src, "inventory.mjs"),
          }));
        },
      },
    ],
    alias: {
      "@medusajs/framework/utils": join(src, "utils.mjs"),
      "@medusajs/medusa/core-flows": join(src, "core.mjs"),
      "@mercurjs/core/workflows": join(src, "mercur.mjs"),
    },
  });
  const { default: verify } = createRequire(import.meta.url)(outfile);
  Object.assign(process.env, {
    AGESTYLES_CI_DISPOSABLE: "true",
    EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
    DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:15472/agestyles_mercur_lab",
    EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: "pk_fixture",
    AGESTYLES_LAB_SEEDED_PASSWORD: "fixturepassword",
  });
  const scenarios = [
    "guard-off",
    "pass",
    "order",
    "encoding",
    "leak",
    "changed",
    "wrong-region",
    "wrong-price",
  ];
  const originalFetch = globalThis.fetch;
  try {
    for (const scenario of scenarios) {
      process.env.AGESTYLES_FAVORITE_FILTER_PROBE = scenario === "guard-off" ? "false" : "true";
      let usd = false,
        tax = false,
        sale = false,
        draft,
        prices = [{ id: "eur-original", amount: 49, currency_code: "eur" }],
        productReads = 0,
        regionReads = 0;
      const actions = [];
      const sellers = [
        {
          id: "A",
          handle: "agestyles-lab-a2",
          metadata: { agestyles_lab_fixture: "multi-store-v1" },
        },
        {
          id: "B",
          handle: "agestyles-lab-b2",
          metadata: { agestyles_lab_fixture: "multi-store-v1" },
        },
      ];
      const target = {
        id: "offer-target",
        sku: "AGESTYLES-LAB-A2-COMMON-01",
        variant_id: "variant-priced",
        seller_id: "A",
        product_id: "prod-priced",
        inventory_item_link: { inventory_item_id: "inventory-fixture" },
      };
      const sold = {
        id: "offer-sold",
        sku: "AGESTYLES-LAB-A2-RESTOCK-01",
        variant_id: "variant-sold",
        seller_id: "A",
      };
      const other = {
        id: "offer-other",
        sku: "AGESTYLES-LAB-B2-COMMON-01",
        variant_id: "variant-priced",
        seller_id: "B",
      };
      const regionList = () => [
        { id: "r-eur", currency_code: "eur", countries: [{ iso_2: "de" }] },
        ...(usd ? [{ id: "r-usd", currency_code: "usd", countries: [{ iso_2: "us" }] }] : []),
      ];
      const priceRows = (id) =>
        id === target.id
          ? structuredClone(prices)
          : [{ id: "other-price", amount: id === sold.id ? 51 : 49, currency_code: "eur" }];
      const query = {
        graph: async ({ entity, filters }) => {
          if (entity === "seller")
            return {
              data: sellers.filter((s) =>
                filters.id ? s.id === filters.id : s.handle === filters.handle,
              ),
            };
          if (entity === "member") return { data: [{ id: "member-a" }] };
          if (entity === "product") return { data: draft ? [draft] : [] };
          if (entity === "offer")
            return {
              data: [target, sold, other]
                .filter((o) => !filters.id || o.id === filters.id)
                .map((o) => ({ ...o, prices: priceRows(o.id) })),
            };
          throw Error("unexpected mock query entity " + entity);
        },
      };
      const container = {
        resolve: (key) => {
          if (key === "query") return query;
          if (key === "region") return { listRegions: async () => regionList() };
          if (key === "tax")
            return {
              listTaxRegions: async () => (tax ? [{ id: "tax-us", country_code: "us" }] : []),
            };
          if (key === "seller")
            return {
              listSellerMembers: async () => [
                { id: "seller-member-a", is_owner: true, seller_id: "A", member_id: "member-a" },
              ],
            };
          throw Error("unexpected fixture resolve " + key);
        },
      };
      globalThis.__ag340 = {
        createRegion: async () => {
          assert(!usd);
          usd = true;
          actions.push("create-usd");
          return { result: [regionList()[1]] };
        },
        createTax: async () => {
          assert(!tax);
          tax = true;
          actions.push("create-tax");
          return { result: [{ id: "tax-us" }] };
        },
        updateOffers: async ({ input }) => {
          prices = input.offers[0].prices.map((p, i) => ({ ...p, id: p.id ?? "synthetic-" + i }));
          actions.push(prices.length === 1 ? "restore-prices" : "add-usd-price");
          return { result: [] };
        },
        createSale: async () => {
          sale = true;
          actions.push("create-sale");
          return { result: [{ id: "sale" }] };
        },
        deleteSale: async () => {
          sale = false;
          actions.push("delete-sale");
          return { result: [] };
        },
        deleteRegion: async () => {
          usd = false;
          actions.push("delete-usd");
          return { result: [] };
        },
        deleteTax: async () => {
          tax = false;
          actions.push("delete-tax");
          return { result: [] };
        },
      };
      const json = (body, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      const owner = (opts) => opts.headers["x-seller-id"];
      globalThis.fetch = async (input, opts) => {
        const u = new URL(input);
        assert.equal(u.origin, "http://127.0.0.1:19081");
        const p = u.pathname,
          currency = u.searchParams.get("region_id") === "r-usd" ? "usd" : "eur";
        if (p === "/store/offers") {
          const id = u.searchParams.get("id"),
            o = [target, sold, other].find((x) => x.id === id),
            rows = priceRows(id);
          const base = rows.find((x) => x.currency_code === currency && x.min_quantity == null);
          const amount = base
            ? currency === "usd" && sale && id === target.id
              ? 35
              : base.amount
            : null;
          return json({
            offers: [
              {
                ...o,
                seller: { id: o.seller_id, name: o.seller_id },
                product_variant: { price_set: { id: "price-set" } },
                prices: rows,
                calculated_price:
                  amount === null
                    ? null
                    : {
                        calculated_amount: amount,
                        currency_code: currency,
                        original_amount: base.amount,
                      },
                in_stock: id !== sold.id,
                inventory_quantity: id === sold.id ? 0 : 25,
              },
            ],
          });
        }
        if (p.startsWith("/store/regions/")) {
          regionReads++;
          const reg = regionList().find((x) => p.endsWith("/" + x.id));
          return json({
            region:
              scenario === "wrong-region" && reg.id === "r-usd"
                ? { ...reg, currency_code: "eur" }
                : reg,
          });
        }
        if (p === "/auth/member/emailpass") return json({ token: "fixture-token" });
        if (p === "/vendor/members/me")
          return json({ seller_member: { is_owner: true, permissions: { products: "manage" } } });
        if (p === "/vendor/agestyles/products") {
          const b = JSON.parse(opts.body);
          draft = {
            id: "draft",
            title: b.title,
            status: "draft",
            metadata: { agestyles_request_id: owner(opts) + ":" + b.request_id },
          };
          actions.push("draft-create");
          return json({ product: draft, repeated: false }, 201);
        }
        if (p === "/vendor/products/draft") return json({}, owner(opts) === "A" ? 200 : 404);
        if (p === "/vendor/agestyles/products/draft/changes") {
          draft = undefined;
          actions.push("draft-delete");
          return json({ deleted: true });
        }
        if (p === "/store/products") {
          productReads++;
          assert(
            usd && prices.some((x) => x.currency_code === "usd"),
            "probe must run before restore",
          );
          assert(!sale, "probe should use base price, not sale");
          const ids = [...u.searchParams.entries()]
            .filter(([k]) => k === "id" || k.startsWith("id["))
            .map((x) => x[1]);
          if (scenario === "encoding" && ids.length > 1)
            return json({ message: "fixture unsupported" }, 400);
          const variant = {
            id: "variant-priced",
            inventory_quantity: 25,
            calculated_price: {
              calculated_amount: currency === "usd" ? (scenario === "wrong-price" ? 39 : 40) : 49,
              currency_code: currency,
            },
          };
          const baseline = [
            { id: "prod-z", title: "Z", variants: [] },
            { id: "prod-priced", title: "Priced", variants: [variant] },
            { id: "prod-a", title: "A", variants: [] },
            { id: "prod-b", title: "B", variants: [] },
          ];
          let rows = ids.length ? baseline.filter((x) => ids.includes(x.id)) : baseline.slice();
          if (scenario === "leak" && ids.includes("draft")) rows = [...rows, draft];
          if (scenario === "changed" && ids.length > 1)
            rows = rows.map((x) => ({ ...x, title: "changed" }));
          if ((scenario === "order" && ids.length > 1) || u.searchParams.get("order") === "id")
            rows = rows.slice().sort((a, b) => a.id.localeCompare(b.id));
          return json({ products: rows, count: rows.length });
        }
        throw Error("unexpected mock endpoint " + p);
      };
      const out = [],
        old = console.log;
      let err;
      console.log = (...args) => out.push(args.join(" "));
      try {
        await verify({ container, args: [] });
      } catch (e) {
        err = e;
      } finally {
        console.log = old;
      }
      assert(
        !usd && !tax && !sale && draft === undefined,
        "all simulated temporary fixture resources restored",
      );
      assert.deepEqual(
        prices.map(({ id, amount, currency_code }) => ({ id, amount, currency_code })),
        [{ id: "eur-original", amount: 49, currency_code: "eur" }],
      );
      if (scenario === "guard-off") {
        assert(!err);
        assert.equal(productReads, 0);
        assert.equal(regionReads, 0);
        assert(!out.some((x) => x.includes("AG340_AG320_RESTORATION_VERIFIED")));
      } else {
        assert(
          out.some((x) => x.includes("AG340_AG320_RESTORATION_VERIFIED")),
          "even failure must verify restoration before propagation",
        );
        if (["pass", "order", "encoding"].includes(scenario)) assert(!err);
        if (scenario === "pass") assert(out.some((x) => x.includes("PASS: pinned public filter")));
        if (scenario === "order")
          assert(out.some((x) => x.includes("AG340_UNSUPPORTED_DEFAULT_ORDER")));
        if (scenario === "encoding")
          assert(out.some((x) => x.includes("AG340_UNSUPPORTED_FILTER_ENCODING")));
        if (["leak", "changed", "wrong-region", "wrong-price"].includes(scenario)) {
          assert(err);
          assert(
            !out.some(
              (x) => x.includes("PASS: pinned public filter") || x.includes("AG340_UNSUPPORTED"),
            ),
          );
        }
        if (scenario !== "wrong-region")
          assert(actions.indexOf("draft-delete") < actions.indexOf("restore-prices"));
      }
      console.log(
        JSON.stringify({
          scenario,
          productReads,
          regionReads,
          restored: true,
          expectedFailure: Boolean(err),
          actions,
        }),
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.__ag340;
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
