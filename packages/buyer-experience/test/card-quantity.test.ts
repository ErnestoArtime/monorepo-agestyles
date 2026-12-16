import { test } from "node:test";
import assert from "node:assert/strict";
import { cardQuantity } from "../src/lib/card-quantity.ts";

const a = { id: "line-a", product_id: "p", metadata: { offer_id: "a" }, quantity: 1 };
const b = { ...a, id: "line-b", metadata: { offer_id: "b" }, quantity: 2 };
test("isolates offers even when two sellers share the same product", () => {
  assert.deepEqual(cardQuantity([a, b], "p", "b"), { quantity: 2, lineId: "line-b" });
  assert.equal(cardQuantity([b], "p", "a").quantity, 0);
  assert.equal(cardQuantity(null, "p").quantity, 0);
});
test("a single chosen variant can be edited; multiple lines require an explicit choice", () => {
  assert.deepEqual(cardQuantity([a], "p"), { quantity: 1, lineId: "line-a" });
  assert.deepEqual(cardQuantity([a, b], "p"), { quantity: 3, lineId: undefined });
  assert.deepEqual(cardQuantity([a, { ...a, id: "duplicate" }], "p", "a"), {
    quantity: 2,
    lineId: undefined,
  });
  assert.equal(cardQuantity([a], "other").quantity, 0);
});
