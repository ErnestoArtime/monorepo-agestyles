import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import "./fixtures/relative-ts.mjs";
const { verifiedPublicContext, readScopedPublicBatches, compareDirectPublicOffers } =
  await import("../src/lib/seller-product-direct-probe.ts");
const { createProductReadSession, hydrateProductPage, hydrateProductExport } =
  await import("../src/lib/seller-product-read-session.ts");
test("publishable channel and selected region exact, revoked/foreign/multiple reject", () => {
  const keys = [{ id: "k", sales_channels_link: [{ sales_channel_id: "sc" }] }],
    regions = [{ id: "r", currency_code: "usd" }];
  assert.deepEqual(verifiedPublicContext(keys, regions, "r", 0), {
    channelId: "sc",
    regionId: "r",
    currency: "usd",
  });
  for (const k of [
    [],
    [...keys, ...keys],
    [{ ...keys[0], revoked_at: "1970-01-01T00:00:00Z" }],
    [{ ...keys[0], sales_channels_link: [] }],
    [{ ...keys[0], sales_channels_link: [{ sales_channel_id: "a" }, { sales_channel_id: "b" }] }],
  ])
    assert.throws(() => verifiedPublicContext(k, regions, "r", 0));
  assert.throws(() => verifiedPublicContext(keys, regions, "foreign", 0));
});
const offer = (id, product, variant, seller = "A", published = true) => ({
  id,
  seller_id: seller,
  product_id: product,
  variant_id: variant,
  sku: id + "-sku",
  product: { id: product, status: published ? "published" : "draft" },
  product_variant: { price_set: { id: "ps-" + variant } },
});
const price = (row, amount = 10, quantity = 2) => ({
  ...row,
  calculated_price: {
    calculated_amount: amount,
    original_amount: 12,
    currency_code: "usd",
    calculated_price: { id: "price-" + row.id },
    original_price: { id: "base-" + row.id },
  },
  inventory_quantity: quantity,
  in_stock: quantity > 0,
});
const source = [
  offer("o1", "p1", "v1"),
  offer("o2", "p2", "v2", "A", false),
  offer("o3", "p3", "v3"),
];
test("direct scoped graph exact, visibility and enrichment once, price identity/stock parity", async () => {
  let graph = 0,
    enrich = 0;
  const result = await readScopedPublicBatches({
    sellerId: "A",
    productIds: ["p3", "p1", "p2"],
    port: async (q) => {
      graph++;
      assert.deepEqual(q.filters, { seller_id: "A", product_id: ["p1", "p2", "p3"] });
      return { data: source.map((r) => ({ ...r })), metadata: { count: 3, skip: 0 } };
    },
    visible: (r) => r.product.status === "published",
    enrich: async (rows) => {
      enrich++;
      rows.forEach((r, i) => Object.assign(r, price(r, 10 + i, 2 - i)));
    },
  });
  assert.equal(graph, 1);
  assert.equal(enrich, 1);
  assert.equal(result.sourceCount, 3);
  const http = [price(source[0], 10, 2), price(source[2], 11, 1)];
  assert.equal(compareDirectPublicOffers(result.rows, http).count, 2);
  const wrong = structuredClone(http);
  wrong[0].calculated_price.calculated_price.id = "foreign-price";
  assert.throws(() => compareDirectPublicOffers(result.rows, wrong), /differs/);
  wrong[0] = price(source[0], 10, 0);
  assert.throws(() => compareDirectPublicOffers(result.rows, wrong), /differs/);
});
test("direct refuses incomplete, foreign and duplicate source before enrich", async () => {
  for (const [rows, count] of [
    [[source[0]], 2],
    [[offer("x", "p1", "v1", "B")], 1],
    [[source[0], offer("x", "p1", "v1")], 2],
  ]) {
    await assert.rejects(
      readScopedPublicBatches({
        sellerId: "A",
        productIds: ["p1"],
        port: async () => ({ data: rows, metadata: { count, skip: 0 } }),
        visible: () => true,
        enrich: async () => {
          throw Error("must not enrich");
        },
      }),
    );
  }
});
const identity = {
  sellerId: "A",
  memberId: "m",
  membershipId: "link",
  regionId: "r",
  currency: "usd",
  channelId: "sc",
  permissionsEnforced: true,
  products: "manage",
  offers: "manage",
  inventory: "manage",
};
const names = Array.from({ length: 85 }, (_, i) => ({
  id: "p" + String(i).padStart(2, "0"),
  title: "Camiseta " + i,
  status: "published",
  created_at: "2026-12-01",
  variants: [{ id: "v" + i, title: "M", sku: "master-foreign-" + i }],
  categories: [{ id: "c", name: "Ropa" }],
}));
const variants = names.map((p, i) => ({
  sellerId: "A",
  productId: p.id,
  variantId: "v" + i,
  sku: "own-" + i,
  available: i === 2 ? null : 2,
  publicPrice: { amount: 10, currency_code: "usd", from: false },
}));
const commercial = names.map((p) => ({
  sellerId: "A",
  productId: p.id,
  price: { amount: 10, currency_code: "usd", from: false },
}));
const privateRows = names.map((p, i) => ({
  product_id: p.id,
  variant_id: "v" + i,
  sku: "own-" + i,
  price: 12,
  currency_code: "usd",
  available: i === 2 ? null : 2,
}));
const scope = (i = identity) => ({
  ...i,
  visibleProductIds: new Set(names.map((p) => p.id)),
  masterSkuVerifiedIds: new Set(),
});
const sourceData = { products: names, variants, commercial, complete: true };
const session = (changes = {}) =>
  createProductReadSession({
    identity,
    scope: scope(),
    source: sourceData,
    exportFacts: privateRows,
    observedAt: 0,
    ...changes,
  });
test("version stable source reorder, exact 85 rows over 3 pages; no mutation leak", async () => {
  const a = session(),
    b = session({
      observedAt: 1000,
      source: {
        ...sourceData,
        products: [...names].reverse(),
        variants: [...variants].reverse(),
        commercial: [...commercial].reverse(),
      },
      exportFacts: [...privateRows].reverse(),
    });
  assert.equal(a.version, b.version);
  assert.notEqual(a.observedAt, b.observedAt);
  const all = [];
  for (const offset of [0, 40, 80]) {
    const p = await a.page(identity, { offset: String(offset), sort: "name" }, a.version);
    assert.equal(p.page.count, 85);
    all.push(...p.page.rows.map((r) => r.product.id));
  }
  assert.equal(new Set(all).size, 85);
  const first = await a.page(identity, {}, a.version);
  first.page.rows[0].product.title = "corrupted";
  assert.notEqual((await a.page(identity, {}, a.version)).page.rows[0].product.title, "corrupted");
  await assert.rejects(a.page(identity, { offset: "40" }), { code: "stale" });
  const changed = session({
    exportFacts: privateRows.map((x, i) => (i === 0 ? { ...x, price: 13 } : x)),
  });
  assert.notEqual(changed.version, a.version);
  await assert.rejects(changed.page(identity, { offset: "40" }, a.version), { code: "stale" });
  await assert.rejects(a.page({ ...identity, memberId: "other" }, {}, a.version), {
    code: "forbidden",
  });
  await assert.rejects(a.page({ ...identity, regionId: "other" }, {}, a.version), {
    code: "forbidden",
  });
});
test("masked session cannot leak changes to prices, stock or exports via version", async () => {
  const masked = { ...identity, offers: "none", inventory: "none" };
  const a = session({ identity: masked, scope: scope(masked) }),
    b = session({
      identity: masked,
      scope: scope(masked),
      source: {
        ...sourceData,
        commercial: commercial.map((x) => ({
          ...x,
          price: { amount: 999, currency_code: "usd", from: false },
        })),
        variants: variants.map((x) => ({ ...x, available: 999 })),
      },
      exportFacts: [],
    });
  assert.equal(a.version, b.version);
  const p = await a.page(masked, {}, a.version);
  assert(p.page.rows.every((r) => !Object.hasOwn(r, "price") && !Object.hasOwn(r, "available")));
  await assert.rejects(a.page(masked, { sort: "price" }, a.version), { code: "forbidden" });
  await assert.rejects(a.selectExport(masked, {}, a.version), { code: "forbidden" });
});
test("exact filtered bulk selection, private export price & options, thumbnail only requested page", async (t) => {
  const s = session(),
    first = await s.page(identity, { sort: "name" }, s.version);
  const hydrate = await hydrateProductPage(first.page.rows, async (ids) => {
    assert.equal(ids.length, 40);
    return ids.map((id) => ({ id, thumbnail: "photo-" + id, secret: "never" })).reverse();
  });
  assert.equal(hydrate[0].product.thumbnail, "photo-" + first.page.rows[0].product.id);
  assert(!JSON.stringify(hydrate).includes("never"));
  await assert.rejects(hydrateProductPage(first.page.rows, async () => [{ id: "foreign" }]));
  const selected = await s.selectExport(identity, { q: "own-2" }, s.version, ["p02"]);
  assert.equal(selected.rows.length, 1);
  assert.equal(selected.privateFacts[0].price, 12);
  assert.equal(selected.privateFacts[0].available, null);
  const payload = await hydrateProductExport(selected, async (ids) => {
    assert.deepEqual(ids, ["p02"]);
    return [
      {
        id: "p02",
        title: "Camiseta 2",
        description: "Texto; real",
        variants: [
          {
            id: "v2",
            title: "M",
            sku: "foreign-master",
            options: [{ value: "M", option: { title: "Talla" } }],
          },
        ],
      },
    ];
  });
  assert.equal(payload.products[0].variants[0].sku, "own-2");
  assert.equal(payload.products[0].description, "Texto; real");
  assert.equal(payload.offers[0].price, 12);
  assert.equal(payload.offers[0].available, null);
  assert(!JSON.stringify(payload).includes("foreign-master"));
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const local =
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !specifier.endsWith(".ts") &&
        !specifier.endsWith(".js");
      const app =
        (context.parentURL ?? "").includes("/business-app/lib/") &&
        (context.parentURL ?? "").endsWith(".ts");
      return next(local && app ? specifier + ".ts" : specifier, context);
    },
  });
  t.after(() => hook.deregister());
  const { exportCsv } = await import("../../business-app/lib/catalog-csv-store.ts");
  const csv = exportCsv(payload.products, payload.offers);
  assert.equal(
    csv,
    'product_id;sku;titulo;descripcion;variante;talla;color;precio;existencias\r\np02;own-2;Camiseta 2;"Texto; real";;M;;12;',
  );
  await assert.rejects(
    hydrateProductExport(selected, async () => [{ id: "p02", title: "changed", variants: [] }]),
    { code: "stale" },
  );
  await assert.rejects(s.selectExport(identity, { q: "own-2" }, s.version, ["p01"]), {
    code: "invalid-query",
  });
  await assert.rejects(s.selectExport(identity, { offset: "40" }, s.version), {
    code: "invalid-query",
  });
});

test("whole catalogue export includes archived unlike filtered active selection", async () => {
  const changed = names.map((p, i) =>
    i === 0 ? { ...p, status: "draft", metadata: { agestyles_archived_at: true } } : p,
  );
  const s = session({ source: { ...sourceData, products: changed } });
  const filtered = await s.selectExport(identity, {}, s.version);
  const all = await s.selectCatalogueExport(identity, s.version);
  assert.equal(filtered.rows.length, 84);
  assert.equal(all.rows.length, 85);
  assert(all.rows.some((r) => r.product.id === "p00"));
});
