import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { verifiedRestock } = await import("../src/lib/catalog-restock-rules.ts");
const { newestFirst } = await import("../src/lib/product-publication.ts");

const offer = (id, seller, stock, extra = {}) => ({
  id,
  seller,
  managed: true,
  priced: true,
  levels: [{ item: id, location: seller + "-warehouse", stock, reserved: 0 }],
  ...extra,
});
const receipt = {
  seller_id: "a",
  inventory_item_id: "m",
  location_id: "a-warehouse",
  type: "alta",
  delta: 4,
  quantity_before: 0,
  quantity_after: 4,
};
const snapshot = (...offers) => ({ product: "shirt", offers });
const check = (before, after, patch = {}) =>
  verifiedRestock({ before, receipt: { ...receipt, ...patch } }, after);
const evidence = (global) => ({
  catalog_restock_product_id: "shirt",
  catalog_restock_global: global,
});

test("actual inbound after all variants and stores reached zero makes a novelty", () => {
  assert.deepEqual(
    check(
      snapshot(offer("m", "a", 0), offer("l", "a", 0), offer("x", "b", 0)),
      snapshot(offer("m", "a", 4), offer("l", "a", 0), offer("x", "b", 0)),
    ),
    evidence(true),
  );
});
test("another seller with stock means novelty only in the restocked store", () => {
  assert.deepEqual(
    check(
      snapshot(offer("m", "a", 0), offer("x", "b", 5)),
      snapshot(offer("m", "a", 4), offer("x", "b", 5)),
    ),
    evidence(false),
  );
});
test("another variant in the same store or another warehouse prevents novelty", () => {
  assert.equal(
    check(
      snapshot(offer("m", "a", 0), offer("l", "a", 1)),
      snapshot(offer("m", "a", 4), offer("l", "a", 1)),
    ),
    null,
  );
  const warehouse = { item: "m", location: "a-secondary", stock: 1, reserved: 0 };
  const add = (stock) =>
    offer("m", "a", stock, { levels: [...offer("m", "a", stock).levels, warehouse] });
  assert.equal(check(snapshot(add(0)), snapshot(add(4))), null);
});
test("unknown, unmanaged, backorder, missing or unpriced target never prove a receipt", () => {
  for (const other of [
    offer("l", "a", NaN),
    offer("l", "a", 0, { managed: false }),
    offer("l", "a", 0, { levels: [] }),
  ])
    assert.equal(
      check(snapshot(offer("m", "a", 0), other), snapshot(offer("m", "a", 4), other)),
      null,
    );
  assert.equal(
    check(
      snapshot(offer("m", "a", 0, { priced: false })),
      snapshot(offer("m", "a", 4, { priced: false })),
    ),
    null,
  );
  assert.deepEqual(
    check(
      snapshot(offer("m", "a", 0), offer("x", "b", NaN)),
      snapshot(offer("m", "a", 4), offer("x", "b", NaN)),
    ),
    evidence(false),
  );
});
test("positive-to-positive, zero-to-zero, adjustments and reservations aren't receipts", () => {
  assert.equal(
    check(snapshot(offer("m", "a", 2)), snapshot(offer("m", "a", 6)), {
      quantity_before: 2,
      quantity_after: 6,
    }),
    null,
  );
  assert.equal(
    check(snapshot(offer("m", "a", 0)), snapshot(offer("m", "a", 0)), {
      delta: 0,
      quantity_after: 0,
    }),
    null,
  );
  assert.equal(
    check(snapshot(offer("m", "a", 0)), snapshot(offer("m", "a", 4)), { type: "ajuste" }),
    null,
  );
  assert.equal(
    check(
      snapshot(offer("m", "a", 0)),
      snapshot(offer("m", "a", 4, { levels: [{ ...offer("m", "a", 4).levels[0], reserved: 4 }] })),
    ),
    null,
  );
});
test("scope changes and concurrent other stock changes are ambiguous, not evidence", () => {
  const before = snapshot(offer("m", "a", 0), offer("l", "a", 0));
  assert.equal(check(before, snapshot(offer("m", "a", 4))), null);
  assert.equal(check(before, snapshot(offer("m", "a", 4), offer("l", "a", 1))), null);
  assert.equal(
    check(before, snapshot(offer("m", "a", 4), offer("l", "a", 0, { priced: false }))),
    null,
  );
});
test("latest verified reentry sorts before first publication, with stable ties and paging", () => {
  const old = {
    id: "a",
    publication_at: "2026-12-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
    restocked_at: "2027-01-02T00:00:00Z",
  };
  const newer = { id: "b", publication_at: "2027-01-01T00:00:00Z" };
  const same = { ...old, id: "z" };
  assert.deepEqual(
    [newer, same, old].sort(newestFirst).map((x) => x.id),
    ["a", "z", "b"],
  );
  assert.deepEqual(
    [newer, same, old]
      .sort(newestFirst)
      .slice(1, 2)
      .map((x) => x.id),
    ["z"],
  );
  assert.equal(newestFirst({ ...old, restocked_at: "2026-01-01T00:00:00Z" }, newer) > 0, true);
});
