import assert from "node:assert/strict";
import { test } from "node:test";
import { reorderLines } from "../src/lib/reorder.ts";

test("buying again adds what is left and says when something is missing", () => {
  const offers = new Map([
    ["a", { in_stock: true, inventory_quantity: 9 }],
    ["b", { in_stock: true, inventory_quantity: 1 }],
    ["c", { in_stock: false, inventory_quantity: 0 }],
    ["d", { in_stock: true, inventory_quantity: null }],
  ]);
  const line = (offer_id: string | null, quantity = 2) => ({ offer_id, quantity });
  assert.deepEqual(reorderLines([line("a"), line("d")], offers), {
    add: [
      { offerId: "a", quantity: 2 },
      { offerId: "d", quantity: 2 },
    ],
    short: false,
  });
  assert.deepEqual(reorderLines([line("b")], offers), {
    add: [{ offerId: "b", quantity: 1 }],
    short: true,
  });
  assert.deepEqual(reorderLines([line("c"), line("gone"), line(null)], offers), {
    add: [],
    short: true,
  });
});
