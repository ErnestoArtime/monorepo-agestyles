import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { compactInventorySql, projectCompactInventory, decodeCompactInventory } =
  await import("../src/lib/inventory-compact-probe.ts");
const ctx = {
  actorType: "member",
  actorId: "m",
  sellerId: "s",
  sellerMemberId: "l",
  permissionsEnforced: true,
  permissions: { inventory_items: "view", products: "view", offers: "view" },
};
const items = [
  { id: "i1", sku: "001" },
  { id: "i2", sku: "002" },
  { id: "i3", sku: "003" },
];
const offer = (item, v) => ({
  item_id: item,
  offer_id: "o" + v,
  product_id: "p",
  variant_id: v,
  offer_sku: "sku" + v,
  required_quantity: "1",
  link_count: 1,
  variant_product_id: "p",
  verified_product_id: "p",
  variant_title: "M / Azul",
  variant_sku: "code" + v,
  product_title: "Camiseta",
  status: "published",
});
const source = {
  items,
  warehouses: [{ id: "w", name: "Almacén A" }],
  levels: [
    { inventory_item_id: "i1", location_id: "w", physical: "4", reserved: "1" },
    { inventory_item_id: "i2", location_id: "w", physical: "0", reserved: "0" },
  ],
  offered: [offer("i1", "v1"), offer("i2", "v2")],
  native: [],
  products: [
    {
      id: "p",
      title: "Camiseta",
      status: "published",
      categories: [{ name: "Ropa" }],
      product_attribute_values: [{ name: "Marca A", attribute: { name: "Marca" } }],
    },
  ],
  prices: [
    {
      id: "price1",
      offer_id: "ov1",
      amount: "40",
      currency_code: "usd",
      min_quantity: null,
      max_quantity: null,
      price_rules: [],
    },
  ],
  activity: [],
  itemCount: 3,
  levelCount: 2,
  issues: 0,
  activityLoaded: false,
};
const query = {
  q: "",
  filters: {},
  stock: "all",
  facet: "size",
  breakdown: "warehouse",
  offset: 0,
  limit: 1,
};
test("whole product group with two items; global totals/facets/export across pages", async () => {
  const out = await projectCompactInventory(ctx, source, query, true);
  assert(out.page.complete);
  assert.equal(out.page.groups[0].rows.length, 2);
  assert.equal(out.page.matchedGroups, 2);
  assert.equal(out.page.matchedRecords, 3);
  assert.equal(out.page.totals.physical, 4);
  assert.equal(out.page.totals.value, 160);
  assert.equal(out.page.totals.unknown, 1);
  assert.equal(out.exportRows.length, 3);
  assert.equal(out.page.nextOffset, 1);
  const filtered = await projectCompactInventory(ctx, source, { ...query, q: "talla M" }, true);
  assert.equal(filtered.page.matchedRecords, 2);
  assert.equal(filtered.exportRows.length, 2);
  const next = await projectCompactInventory(ctx, source, { ...query, offset: 1 }, true);
  assert.equal(next.page.groups[0].rows[0].fact.available, null);
  assert.deepEqual(next.page.totals, out.page.totals);
  assert.deepEqual(next.exportRows, out.exportRows);
});
test("masked rows cannot reveal product/price via search, facets or export", async () => {
  const masked = { ...ctx, permissions: { inventory_items: "view" } };
  const own = { ...source, offered: [], native: [], products: [], prices: [] };
  const out = await projectCompactInventory(masked, own, query, true);
  assert(out.page.complete);
  assert(!("value" in out.page.totals));
  assert(!("price" in out.exportRows[0].fact));
  assert.equal(out.exportRows[0].title, "001");
  const noMatch = await projectCompactInventory(masked, own, { ...query, q: "Camiseta" }, true);
  assert.equal(noMatch.page.matchedRecords, 0);
  await assert.rejects(
    projectCompactInventory(masked, own, { ...query, filters: { min: "1" } }, true),
  );
});
test("partial and duplicate source cannot export; unknown not zero", async () => {
  for (const bad of [
    { ...source, issues: 1 },
    { ...source, itemCount: 20001 },
    { ...source, levels: [source.levels[0], source.levels[0]] },
  ]) {
    const out = await projectCompactInventory(ctx, bad, query, true);
    assert(!out.page.complete);
    assert.equal(out.exportRows, undefined);
    assert.equal(out.page.groups.length, 0);
  }
});
test("query projects no product/price fields for masked roles and no thumbnail before page", () => {
  const q = compactInventorySql(false, false, false);
  assert.doesNotMatch(
    q,
    /offer_offer_pricing_price|product_attribute_value_link|thumbnail|actor_email/,
  );
  assert.match(q, /seller_id=:seller/);
  const full = compactInventorySql(true, true, true);
  assert.match(full, /offer_offer_pricing_price/);
  assert.match(full, /product_attribute_value_link/);
  assert.doesNotMatch(full, /thumbnail|actor_email|actor_id/);
});

test("tuple decoder rejects unexpected version, columns, lengths and absent counts", () => {
  const empty = {
    format: "tuple-v1",
    itemCount: 0,
    levelCount: 0,
    issues: 0,
    activityLoaded: false,
    items: [],
    warehouses: [],
    levels: [],
    offered: [],
    native: [],
    products: [],
    prices: [],
    activity: [],
  };
  assert.deepEqual(decodeCompactInventory({ ...empty, items: [["i", "sku"]] }).items, [
    { id: "i", sku: "sku" },
  ]);
  for (const bad of [
    { ...empty, format: "v2" },
    { ...empty, items: [["i"]] },
    { ...empty, private: "x" },
    { ...empty, itemCount: null },
    { ...empty, activityLoaded: null },
  ])
    assert.throws(() => decodeCompactInventory(bad));
});
