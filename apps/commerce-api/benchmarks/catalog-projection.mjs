/** AG-317: manual synthetic A/B for projected offer fields, no HTTP, DB or production.
 * Run from baseline checkout with BENCHMARK_CANDIDATE_ROOT pointing to a separate worktree
 * with only the documented field list changed.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import "../test/fixtures/relative-ts.mjs";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const other = process.env.BENCHMARK_CANDIDATE_ROOT;
assert(other && resolve(other) !== resolve(root), "Use a separate candidate checkout");
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === "@agestyles/domain/store-closure" ||
      specifier === "@agestyles/domain/havana"
    ) {
      return next(
        pathToFileURL(resolve(root, "packages/domain/src", specifier.split("/").at(-1) + ".ts"))
          .href,
        context,
      );
    }
    return next(specifier, context);
  },
});
const narrowFields =
  "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock";
const modules = await Promise.all([
  import("../src/lib/storefront-catalog.ts"),
  import(pathToFileURL(resolve(other, "apps/commerce-api/src/lib/storefront-catalog.ts")).href),
]);
const source =
  process.env.BENCHMARK_SOURCE_SHA ||
  execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const n = Number(process.argv[2] ?? 10000),
  samples = 10,
  seed = 20270102;
assert(Number.isSafeInteger(n) && n >= 100 && n <= 10000, "Synthetic product count 100..10000");
const categories = Array.from({ length: 10 }, (_, i) => ({
  id: "pcat_" + i,
  name: [
    "Ropa",
    "Calzado",
    "Accesorios",
    "Hogar",
    "Deportes",
    "Camisas",
    "Pantalones",
    "Mochilas",
    "Electricidad",
    "Otras",
  ][i],
  parent_category_id: i > 4 ? "pcat_0" : null,
}));
const sellers = [
  { id: "sel_0", name: "Tienda 0", metadata: {} },
  { id: "sel_1", name: "Tienda 1", metadata: {} },
  { id: "sel_2", name: "Tienda 2", metadata: { agestyles_sales: { mode: "catalog_whatsapp" } } },
];
const products = [],
  offers = [];
for (let i = 0; i < n; i++) {
  const id = "prod_" + String(i).padStart(6, "0"),
    created_at = new Date(Date.UTC(2026, 0, 1) + i * 40000).toISOString();
  const variants = ["S / Azul", "M / Verde", "XL / Negro"].map((title, j) => ({
    id: id + "_v" + j,
    title,
  }));
  products.push({
    id,
    title: ["Camiseta", "Zapato", "Pantalón", "Bolso", "Vestido"][i % 5] + " Modelo " + i,
    handle: "item-" + i,
    thumbnail: "https://example.invalid/" + i + "/0.webp",
    images: Array.from({ length: 4 }, (_, j) => ({
      url: "https://example.invalid/" + i + "/" + j + ".webp",
    })),
    metadata: {
      agestyles_first_published_at: created_at,
      catalog_specifications: { Material: i % 2 ? "Algodón" : "Cuero" },
    },
    created_at,
    categories: [categories[i % 10]],
    options: [{ title: "Color", values: ["Azul", "Verde", "Negro"].map((value) => ({ value })) }],
    variants,
    attributes: [
      { name: "Talla", values: ["S", "M", "XL"].map((name) => ({ name })) },
      { name: "Marca", values: [{ name: "Marca " + (i % 8) }] },
    ],
  });
  for (let j = 0; j < 3; j++) {
    const seller = sellers[(i + j) % 3],
      oid = "offer_" + i + "_" + j,
      amount = 10 + (i % 30) + j,
      priceSet = "ps_" + i + "_" + j;
    const in_stock = i % 17 === 0 ? false : i % 13 === 0 ? undefined : (i + j) % 9 !== 0;
    // Test absent computed price (fallback), qty ladders, zero price and unpriced variants.
    const ordinary = [
      {
        id: "price_" + oid,
        amount: i % 43 === 0 ? 0 : amount,
        currency_code: "usd",
        min_quantity: null,
        max_quantity: null,
      },
      {
        id: "qty_" + oid,
        amount: amount - 2,
        currency_code: "usd",
        min_quantity: 3,
        max_quantity: null,
      },
    ];
    const calculated_price =
      i % 29 === 0
        ? null
        : {
            id: priceSet,
            calculated_amount: i % 43 === 0 ? 0 : amount,
            original_amount: amount + 2,
            currency_code: "usd",
            is_calculated_price_tax_inclusive: false,
            is_original_price_tax_inclusive: false,
            calculated_amount_with_tax: amount,
            calculated_amount_without_tax: amount,
            original_amount_with_tax: amount + 2,
            original_amount_without_tax: amount + 2,
          };
    const prices = i % 31 === 0 ? [] : ordinary;
    const levels = [
      {
        id: "lev_" + oid,
        location_id: "sl_" + j,
        stocked_quantity: in_stock === false ? 0 : 5,
        reserved_quantity: 0,
      },
    ];
    offers.push({
      id: oid,
      product_id: id,
      variant_id: variants[j].id,
      seller_id: seller.id,
      seller: { id: seller.id, name: seller.name, handle: "tienda-" + ((i + j) % 3) },
      in_stock,
      inventory_quantity: in_stock === undefined ? undefined : in_stock ? 5 : 0,
      calculated_price,
      prices,
      shipping_profile_id: "sp_" + j,
      sku: "SKU-" + i + "-" + j,
      ean: "",
      upc: "",
      leadtime_to_ship: 1,
      effective_leadtime_to_ship: 2,
      condition_id: "condition-new",
      metadata: { catalog_record: "fixture-" + oid, source: "synthetic" },
      created_at,
      updated_at: created_at,
      condition: { id: "condition-new", code: "new", label: "Nuevo" },
      product_variant: {
        id: variants[j].id,
        title: variants[j].title,
        sku: "SKU-" + i + "-" + j,
        price_set: { id: priceSet },
      },
      shipping_profile: { id: "sp_" + j, name: "Normal" },
      inventory_item_link: [
        {
          id: "link_" + oid,
          required_quantity: 1,
          inventory_item_id: "inv_" + oid,
          inventory_item: { id: "inv_" + oid, sku: "SKU-" + i + "-" + j, location_levels: levels },
        },
      ],
    });
  }
}
const compact = (o) => ({
  id: o.id,
  seller_id: o.seller_id,
  variant_id: o.variant_id,
  product_id: o.product_id,
  seller: o.seller ? { id: o.seller.id, name: o.seller.name } : null,
  product_variant: { price_set: o.product_variant.price_set },
  prices: o.prices.map(({ amount, currency_code, min_quantity }) => ({
    amount,
    currency_code,
    min_quantity,
  })),
  in_stock: o.in_stock,
  inventory_quantity: o.inventory_quantity,
  calculated_price: o.calculated_price,
  inventory_item_link: o.inventory_item_link.map((l) => ({
    required_quantity: l.required_quantity,
    inventory_item: {
      location_levels: l.inventory_item.location_levels.map(
        ({ location_id, stocked_quantity, reserved_quantity }) => ({
          location_id,
          stocked_quantity,
          reserved_quantity,
        }),
      ),
    },
  })),
});
const cup = (o) => ({
  ...o,
  calculated_price: o.calculated_price
    ? {
        ...o.calculated_price,
        currency_code: "cup",
        calculated_amount: o.calculated_price.calculated_amount * 400,
        original_amount: o.calculated_price.original_amount * 400,
      }
    : null,
  prices: o.prices.map((p) => ({ ...p, currency_code: "cup", amount: p.amount * 400 })),
});
const payloads = new Map();
const storePages = (bucket, key, rows) => {
  for (let off = 0; off < rows.length; off += 100)
    payloads.set(
      bucket + ":" + off,
      JSON.stringify({ [key]: rows.slice(off, off + 100), count: rows.length }),
    );
};
for (const [p, k, rows] of [
  ["/store/products", "products", products],
  ["/store/sellers", "sellers", sellers],
  ["/store/product-categories", "product_categories", categories],
])
  storePages(p, k, rows);
for (const region of ["region_usd", "region_cup"]) {
  const full = region === "region_usd" ? offers : offers.map(cup);
  storePages("full:" + region, "offers", full);
  storePages("narrow:" + region, "offers", full.map(compact));
}
const original = globalThis.fetch;
let calls = 0,
  bytes = 0,
  offerBytes = 0;
globalThis.fetch = async (url) => {
  const u = new URL(url);
  const isOffer = u.pathname === "/store/offers";
  const fields = u.searchParams.get("fields");
  let bucket = u.pathname;
  if (isOffer) {
    assert(
      fields === "+in_stock,+calculated_price,*seller" || fields === narrowFields,
      "unexpected projection",
    );
    bucket = (fields === narrowFields ? "narrow" : "full") + ":" + u.searchParams.get("region_id");
  }
  const data = payloads.get(bucket + ":" + (u.searchParams.get("offset") || "0"));
  assert(data, "bad mock request " + bucket);
  calls++;
  bytes += Buffer.byteLength(data);
  if (isOffer) offerBytes += Buffer.byteLength(data);
  return new Response(data, { status: 200, headers: { "Content-Type": "application/json" } });
};
const watches = new Map(
  products.filter((_, i) => i % 17 === 0).map((p) => [p.id, new Set([null])]),
);
// AG-225 label only when computed price matches active sale amount.
const sales = offers
  .filter((_, i) => i % 73 === 1)
  .filter((o) => !!o.calculated_price)
  .map((o) => ({
    offer_id: o.id,
    amount: o.calculated_price.calculated_amount,
    before: o.calculated_price.original_amount,
    starts_at: null,
    ends_at: "2099-01-01T00:00:00Z",
  }));
const scenarios = [
  { sort: "featured" },
  { sort: "newest" },
  { sort: "price_asc", offset: "240" },
  { q: "camiseta", sort: "featured", size: "M" },
  { q: "camiseta", sort: "newest", seller_id: "sel_1" },
  { q: "zaptao", sort: "featured" },
  { q: "absurdox", sort: "newest" },
  { on_sale: "1", sort: "price_desc" },
  { seller_id: "sel_2", sort: "newest" },
  { seller_id: "sel_1", size: "L", color: "Verde", sort: "featured" },
];
const hash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const stats = (a) => {
  const b = [...a].sort((x, y) => x - y);
  return {
    p50: b[Math.ceil(b.length * 0.5) - 1],
    p95: b[Math.ceil(b.length * 0.95) - 1],
    min: b[0],
    max: b[b.length - 1],
  };
};
const all = [[], []];
const parity = {};
async function work(m, region, scope) {
  const query = m.parseCatalogQuery(scope);
  const cards = await m.catalogWithSoldOut(
    region,
    "pk_fixture",
    watches,
    query.seller_id,
    async () => (region === "region_usd" ? sales : []),
    undefined,
    undefined,
  );
  return m.queryCatalog(cards, query);
}
try {
  for (let i = -2; i < samples; i++) {
    for (const v of i % 2 === 0 ? [0, 1] : [1, 0]) {
      const m = modules[v];
      m.clearCatalogCache();
      calls = bytes = offerBytes = 0;
      const t = performance.now();
      const result = await work(m, "region_usd", { sort: "featured" });
      const elapsed = performance.now() - t;
      const h = hash(result);
      if (parity.first) assert.equal(h, parity.first);
      parity.first = h;
      assert.equal(calls, Math.ceil(n / 100) + Math.ceil((n * 3) / 100) + 2);
      if (i >= 0)
        all[v].push({
          ms: elapsed,
          calls,
          bytes,
          offerBytes,
          rss: process.memoryUsage().rss / 2 ** 20,
        });
    }
  }
  for (const region of ["region_usd", "region_cup"]) {
    for (const scenario of scenarios) {
      const a = await work(modules[0], region, scenario),
        b = await work(modules[1], region, scenario);
      assert.equal(
        hash(a),
        hash(b),
        "public JSON mismatch in " + region + JSON.stringify(scenario),
      );
      parity[region + JSON.stringify(scenario)] = hash(a);
      if (scenario.seller_id)
        assert(a.products.every((p) => p.sellers.every((s) => s.id === scenario.seller_id)));
      if (a.products.length)
        assert(
          a.products.every((p) => p.currency_code === (region === "region_usd" ? "usd" : "cup")),
        );
    }
  }
  console.log(
    JSON.stringify(
      {
        source,
        node: process.version,
        n,
        samples,
        seed,
        fieldSelection: narrowFields,
        fixture:
          "AG309 expanded by official default fields; synthetic projection only; inventory helper required fields retained; pre-serialized JSON mock",
        parity,
        baseline: { timing: stats(all[0].map((x) => x.ms)), counts: all[0][0], raw: all[0] },
        candidate: { timing: stats(all[1].map((x) => x.ms)), counts: all[1][0], raw: all[1] },
      },
      null,
      2,
    ),
  );
} finally {
  globalThis.fetch = original;
}
