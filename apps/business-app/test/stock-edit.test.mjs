import assert from "node:assert/strict";
import { test } from "node:test";
import { freeUnits, stepUnits, stockChanges, unitsText } from "../lib/stock-edit.ts";

const at = { inventory_item_id: "iitem", location_id: "sloc" };
const row = (variant_id, available, stock_at = at) => ({
  variant_id,
  price: 5,
  available,
  stock_at,
});

test("only what changed is recorded, as units in or out", () => {
  const rows = [row("a", 1), row("b", 3), row("c", 2), row("d", 4)];
  assert.deepEqual(stockChanges(rows, { a: "4", b: "0", c: "2", d: "" }), [
    { variant_id: "a", ...at, type: "alta", quantity: 3 },
    { variant_id: "b", ...at, type: "baja", quantity: 3 },
  ]);
});

test("a variant without inventory or with several warehouses is left alone", () => {
  assert.deepEqual(stockChanges([row("a", null), row("b", 1, null)], { a: "3", b: "3" }), []);
});

test("the buttons start from what there is and never go below zero", () => {
  assert.equal(stepUnits(undefined, 1, 1), "2");
  assert.equal(stepUnits("", 1, -1), "0");
  assert.equal(stepUnits("0", 1, -1), "0");
  assert.equal(stepUnits("7", 1, 1), "8");
});

test("only digits are kept", () => {
  assert.equal(unitsText("-0012,5"), "125");
  assert.equal(unitsText("0"), "0");
  assert.equal(unitsText(""), "");
});

test("what an open order holds is not for sale", () => {
  assert.equal(freeUnits({ stocked_quantity: 3, reserved_quantity: 1 }), 2);
  assert.equal(freeUnits({ stocked_quantity: 1, reserved_quantity: 1 }), 0);
  assert.equal(freeUnits({ stocked_quantity: 1, reserved_quantity: 2 }), 0);
  assert.equal(freeUnits({ stocked_quantity: 4 }), 4);
  assert.equal(freeUnits({}), null);
});
