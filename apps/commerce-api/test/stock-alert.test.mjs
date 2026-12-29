import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStockAlert, stockAlert, storedStockAlert } from "../src/lib/stock-alert-rules.ts";

/** Units seen in each check, and in which of them the store is told. */
function told(steps, threshold = 0) {
  let mark = null;
  return steps.map((units) => {
    const next = stockAlert(units, threshold, mark);
    mark = next.mark;
    return next.tell;
  });
}

test("by default only running out is told, once each time", () => {
  assert.deepEqual(told([1, 1, 0, 0, 0, 1, 0]), [false, false, true, false, false, false, true]);
});

test("what was already sold out or low the first time stays quiet", () => {
  assert.deepEqual(told([0, 0]), [false, false]);
  assert.deepEqual(told([1, 1, 0], 3), [false, false, true]);
});

test("a store that asks for it is told before, and again when it runs out", () => {
  assert.deepEqual(told([5, 3, 2, 0], 3), [false, true, false, true]);
  // Some units back after running out are good news, not a warning.
  assert.deepEqual(told([5, 0, 1, 9, 1], 3), [false, true, false, false, true]);
});

test("changing the number does not send a notice for everything under the new one", () => {
  const before = stockAlert(1, 0, null).mark;
  assert.deepEqual(stockAlert(1, 3, before), { mark: "3:low", tell: false });
  assert.equal(stockAlert(0, 3, before).tell, true);
});

test("only whole numbers from 0 to 20", () => {
  assert.equal(parseStockAlert(0), 0);
  for (const value of [-1, 21, 1.5, "2", null, undefined])
    assert.throws(() => parseStockAlert(value));
  assert.equal(storedStockAlert(undefined), 0);
  assert.equal(storedStockAlert("7"), 0);
  assert.equal(storedStockAlert(7), 7);
});
