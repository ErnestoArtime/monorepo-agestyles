import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { expectedStock, syntheticStockFacts, tempStockScaleSql } =
  await import("../src/lib/inventory-stock-scale.ts");
test("bench queries reference only temp clones; scoped Integrity CTE unchanged, exact SKU before filters/page", () => {
  const { statements, combined } = tempStockScaleSql();
  for (const sql of [...Object.values(statements), combined]) {
    assert.doesNotMatch(sql, /\bpublic\b/);
    assert.match(sql, /seller_id=:seller/);
    assert.match(sql, /i\.sku=:sku/);
    assert.match(sql, /pg_temp\."inventory_item"/);
    assert.doesNotMatch(sql, /\b(?:insert|update|delete|drop|truncate)\s+(?:into|from|table)/i);
  }
  assert.equal((combined.match(/with own_item_links as/g) || []).length, 1);
  assert.match(
    combined,
    /jsonb_agg\(to_jsonb\(r\) order by r\.item_id, r\.location_id nulls last\)/,
  );
});
test("two disjoint stores, unknown not zero, stock warehouse facets, exact SKU and foreign exclusion", () => {
  const a = syntheticStockFacts(300, "scale-a"),
    b = syntheticStockFacts(300, "scale-b");
  assert.equal(a.length, 1980);
  assert.equal(b.length, 1980);
  assert.equal(a.filter((r) => r.available === null).length, 180);
  const query = { seller: "scale-a", stock: "all", warehouse: "", sku: "", offset: 0, limit: 40 };
  const all = expectedStock(a, query),
    second = expectedStock(a, { ...query, offset: 40 });
  assert.deepEqual(all.totals, second.totals);
  assert.equal(all.page.length, 40);
  assert.equal(second.page.length, 40);
  assert(
    !all.page.some((x) =>
      second.page.some((y) => x.item_id === y.item_id && x.location_id === y.location_id),
    ),
  );
  assert.equal(
    expectedStock(a, { ...query, stock: "empty", warehouse: "scale-a warehouse 1" }).totals[0]
      .records,
    465,
  );
  assert.equal(expectedStock(a, { ...query, stock: "unknown" }).totals[0].unknown, 180);
  assert.equal(expectedStock(a, { ...query, sku: "scale-a-sku-000005" }).totals[0].records, 2);
  assert.equal(expectedStock(a, { ...query, sku: "scale-b-sku-000005" }).totals[0].records, 0);
  assert(
    a.every(
      (r) =>
        r.item_id.startsWith("scale-a") && (!r.location_id || r.location_id.startsWith("scale-a")),
    ),
  );
});
test("scale bounded and exact synthetic counts", () => {
  assert.throws(() => syntheticStockFacts(10001, "scale-a"));
  assert.equal(syntheticStockFacts(1000, "scale-a").length, 6600);
  assert.equal(syntheticStockFacts(10000, "scale-a").length, 66000);
});
