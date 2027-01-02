import assert from "node:assert/strict";
import test from "node:test";
import { inventoryPage, InventoryProjectionError } from "../src/lib/inventory-page-rules.ts";
// The adapter is test-only. The API module never imports the app; shared rules must be
// extracted and independently verified before an actual endpoint consumes this projection.
import {
  inventorySearch,
  inventoryFacetChoices,
  admits,
  totals,
  breakdown,
} from "../../business-app/lib/inventory-analysis.ts";

const rules = {
  search: inventorySearch,
  admits,
  totals,
  facets: inventoryFacetChoices,
  breakdown,
};
const scope = {
  sellerId: "seller_a",
  memberId: "member_a",
  permissionsEnforced: true,
  inventory: "view",
  products: "view",
  offers: "view",
  itemIds: new Set(["item_a1", "item_a2", "item_a3", "unknown_a", "other_price"]),
  warehouseIds: new Set(["warehouse_a", "warehouse_a2"]),
  productIds: new Set(["product_a", "product_z"]),
  publicProductIds: new Set(["product_shared"]),
};
const query = {
  q: "",
  filters: {},
  stock: "all",
  facet: "size",
  breakdown: "size",
  offset: 0,
  limit: 1,
};
const fact = (patch = {}) => ({
  kind: "Pullovers",
  size: "L",
  brand: "PRIVATE BRAND",
  color: "Azul",
  category: "PRIVATE CATEGORY",
  warehouse: "Centro",
  status: "Borrador",
  activity: "Sin consultar",
  quality: "Con cantidad",
  productId: "product_a",
  price: 12345.67,
  physical: 3,
  reserved: 1,
  available: 2,
  ...patch,
});
const sourceRow = (id, patch = {}) => ({
  sellerId: "seller_a",
  inventoryItemId: id,
  locationId: "warehouse_a",
  title: "PRIVATE TITLE",
  sku: "PRIVATE SKU",
  inventorySku: "OWN-OLD-" + id,
  catalogSkus: ["SECRET VARIANT"],
  publicIdentity: { title: "Camiseta pública", sku: "PUBLIC SKU", productId: "product_shared" },
  priceSellerId: "seller_a",
  fact: fact(),
  ...patch,
});
const rows = [
  sourceRow("item_a3", {
    fact: fact({ productId: "product_z", size: "S", physical: 1, reserved: 0, available: 1 }),
  }),
  sourceRow("item_a1"),
  sourceRow("item_a2", {
    locationId: "warehouse_a2",
    fact: fact({ warehouse: "Sur", size: "XL", physical: 1, reserved: 1, available: 0 }),
  }),
  sourceRow("unknown_a", {
    locationId: undefined,
    fact: fact({ productId: undefined }),
    publicIdentity: { title: "Artículo sin almacén", sku: "UNKNOWN" },
  }),
  sourceRow("other_price", {
    priceSellerId: "seller_b",
    fact: fact({
      productId: "product_z",
      size: "S",
      price: 99991,
      physical: 2,
      reserved: 0,
      available: 2,
    }),
  }),
  sourceRow("item_a1", {
    sellerId: "seller_b",
    title: "FOREIGN SELLER",
    fact: fact({ physical: 1000 }),
  }),
  sourceRow("item_a2", {
    locationId: "warehouse_b",
    title: "FOREIGN WAREHOUSE",
    fact: fact({ physical: 1000 }),
  }),
  sourceRow("foreign_item", { title: "FOREIGN ITEM", fact: fact({ physical: 1000 }) }),
];
const source = { rows, complete: true };
const read = (changes = {}, selectedScope = scope, evidence = source) =>
  inventoryPage(selectedScope, evidence, { ...query, ...changes }, rules);
const error = (code) => (cause) => cause instanceof InventoryProjectionError && cause.code === code;

test("requires a verified actor and inventory read, never an arbitrary seller scope", () => {
  assert.throws(() => read({}, { ...scope, memberId: "" }), error("unauthorized"));
  assert.throws(() => read({}, { ...scope, permissionsEnforced: false }), error("forbidden"));
  assert.throws(() => read({}, { ...scope, inventory: "none" }), error("forbidden"));
  assert.equal(read({}, { ...scope, sellerId: "seller_b", itemIds: new Set() }).matchedRecords, 0);
});

test("ownership and stock states are applied before totals, grouping and paging", () => {
  const first = read();
  assert.equal(first.matchedRecords, 5);
  assert.equal(first.matchedGroups, 3);
  assert.equal(first.loadedGroups, 1);
  assert.equal(first.nextOffset, 1);
  assert.deepEqual(first.stockCounts, { all: 5, empty: 1, low: 3, available: 0, unknown: 1 });
  assert.deepEqual(
    {
      physical: first.totals.physical,
      reserved: first.totals.reserved,
      available: first.totals.available,
      unknown: first.totals.unknown,
    },
    { physical: 7, reserved: 2, available: 5, unknown: 1 },
  );
  assert.equal(first.groups[0].rows.length, 2);
  assert.equal(first.groups[0].rows[1].fact.price, null); // Foreign price never used.
  assert.equal(first.totals.unpriced, 2);
  const next = read({ offset: first.nextOffset });
  assert.equal(next.groups[0].rows.length, 2);
  assert.deepEqual(next.totals, first.totals);
  const last = read({ offset: next.nextOffset });
  assert.equal(last.nextOffset, null);
  assert.equal(last.groups[0].rows[0].fact.available, null);
  assert.equal(last.groups[0].rows[0].fact.quality, "Sin almacén");
  const output = JSON.stringify([first, next, last]);
  for (const forbidden of ["FOREIGN ITEM", "FOREIGN WAREHOUSE", "FOREIGN SELLER", "99991"])
    assert(!output.includes(forbidden));
  const returned = [first, next, last].flatMap((page) =>
    page.groups.flatMap((group) => group.rows),
  );
  assert.equal(new Set(returned.map(({ key }) => key)).size, first.matchedRecords);
});

test("matching after the first group still appears; facets and totals use the full selection", () => {
  const selected = read({ q: "talla XL", stock: "empty" });
  assert.equal(selected.matchedRecords, 1);
  assert.equal(selected.groups[0].rows[0].inventoryItemId, "item_a2");
  assert.equal(selected.totals.available, 0);
  assert.equal(selected.totals.unknown, 0);
  const size = read({ filters: { size: "L" } });
  assert.equal(size.matchedGroups, 1);
  assert.deepEqual(size.facets, [
    { value: "S", count: 2 },
    { value: "L", count: 1 },
    { value: "XL", count: 1 },
    { value: "Sin talla", count: 1 },
  ]);
  const empty = read({ stock: "empty" });
  assert.equal(empty.stockCounts.unknown, 1);
  assert.equal(empty.matchedRecords, 1);
  assert.deepEqual(empty.facets, [{ value: "XL", count: 1 }]);
  const unknown = read({ stock: "unknown" });
  assert.equal(unknown.matchedRecords, 1);
  assert.equal(unknown.totals.unknown, 1);
  assert.equal(unknown.groups[0].rows[0].fact.available, null);
  assert.equal(read({ q: "SKU OWN-OLD-item_a2" }).matchedRecords, 1);
});

test("no product/price rights means private identity and price are masked before search and facets", () => {
  const restricted = { ...scope, products: "none", offers: "none" };
  const page = read({ limit: 40, facet: "brand", breakdown: "category" }, restricted);
  const flattened = page.groups.flatMap((group) => group.rows);
  assert.equal(flattened.length, 5);
  assert.equal(flattened[0].title, "Camiseta pública");
  assert.equal(flattened[0].fact.productId, "product_shared");
  assert.equal(flattened[0].fact.brand, "Sin marca");
  assert(!("price" in flattened[0].fact));
  assert(!("value" in page.totals));
  assert(!("unpriced" in page.totals));
  for (const group of page.breakdown) assert(!("value" in group) && !("unpriced" in group));
  assert.deepEqual(page.facets, [{ value: "Sin marca", count: 5 }]);
  const out = JSON.stringify(page);
  for (const forbidden of ["PRIVATE", "12345.67", "SECRET VARIANT", "product_a", "product_z"])
    assert(!out.includes(forbidden));
  assert.equal(read({ q: "PRIVATE BRAND" }, restricted).matchedRecords, 0);
  assert.equal(read({ q: "SKU OWN-OLD-item_a2" }, restricted).matchedRecords, 1);
  assert.throws(() => read({ filters: { min: "1" } }, restricted), error("forbidden"));
});

test("incomplete source never claims global completeness, and malformed scope/page is rejected", () => {
  const partial = read({}, scope, {
    rows: rows.slice(0, 2),
    complete: false,
    partialReason: "limit",
  });
  assert.equal(partial.complete, false);
  assert.equal(partial.partialReason, "limit");
  assert.throws(() => read({}, scope, { rows: [], complete: false }), error("invalid-source"));
  assert.throws(() => read({ limit: 41 }), error("invalid-query"));
  assert.throws(() => read({ offset: -1 }), error("invalid-query"));
  assert.throws(() => read({ filters: { seller_id: "seller_b" } }), error("invalid-query"));
  assert.throws(
    () => read({}, scope, { rows: [rows[0], rows[0]], complete: true }),
    error("invalid-source"),
  );
  assert.throws(
    () =>
      read({}, scope, {
        rows: [sourceRow("item_a1", { fact: fact({ physical: null }) })],
        complete: true,
      }),
    error("invalid-source"),
  );
});

test("product and offer rights are independent, and unverified public product IDs are omitted", () => {
  const catalogOnly = read({ limit: 40 }, { ...scope, offers: "none" });
  assert.equal(catalogOnly.groups[0].rows[0].fact.brand, "PRIVATE BRAND");
  assert(!("price" in catalogOnly.groups[0].rows[0].fact));
  const pricesOnly = read(
    { limit: 40 },
    { ...scope, products: "none", publicProductIds: new Set() },
  );
  const row = pricesOnly.groups
    .flatMap((group) => group.rows)
    .find(({ inventoryItemId }) => inventoryItemId === "item_a1");
  assert.equal(row.title, "Camiseta pública");
  assert.equal(row.fact.price, 12345.67);
  assert.equal(row.fact.productId, undefined);
  assert.equal(row.fact.brand, "Sin marca");
});

test("a group larger than a page stays intact and offsets count groups, not warehouse records", () => {
  const many = Array.from({ length: 84 }, (_, i) => sourceRow("generated_" + i));
  const last = sourceRow("other_item", { fact: fact({ productId: "product_z" }) });
  const bigScope = {
    ...scope,
    itemIds: new Set([...many, last].map((row) => row.inventoryItemId)),
  };
  const evidence = { rows: [...many, last], complete: true };
  const first = read({ limit: 1 }, bigScope, evidence);
  const second = read({ offset: 1, limit: 1 }, bigScope, evidence);
  assert.equal(first.matchedGroups, 2);
  assert.equal(first.matchedRecords, 85);
  assert.equal(first.groups[0].rows.length, 84);
  assert.equal(second.groups[0].rows.length, 1);
  assert.deepEqual(first.totals, second.totals);
  assert.equal(first.nextOffset, 1);
  assert.equal(second.nextOffset, null);
});

test("private product name/variant/thumbnail survive only the exact product scope", () => {
  const name = {
    id: "product_a",
    product: "PRIVATE NAME",
    variant: "L",
    thumbnail: "/private.webp",
  };
  const source = { rows: [sourceRow("item_a1", { name })], complete: true };
  const own = inventoryPage(scope, source, query, rules);
  assert.deepEqual(own.groups[0].rows[0].name, name);
  for (const denied of [
    { ...scope, products: "none" },
    { ...scope, productIds: new Set() },
  ]) {
    const redacted = inventoryPage(denied, source, query, rules);
    assert.equal(redacted.groups[0].rows[0].name, undefined);
    assert.doesNotMatch(JSON.stringify(redacted), /PRIVATE NAME|private.webp/);
  }
  const mismatch = inventoryPage(
    scope,
    { ...source, rows: [sourceRow("item_a1", { name: { ...name, id: "product_z" } })] },
    query,
    rules,
  );
  assert.equal(mismatch.groups[0].rows[0].name, undefined);
});
