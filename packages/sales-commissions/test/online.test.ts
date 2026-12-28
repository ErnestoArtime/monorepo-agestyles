import assert from "node:assert/strict";
import {
  onlineSaleLines,
  parseReversalNote,
  receivedSaleAdjustment,
  reversalEntries,
  saleTotal,
  type SaleReturn,
  type LedgerEntry,
} from "../src/online.ts";

/** AG-06 phase 4: online sale lines and reversals. Run with `node test/online.test.ts`. */

// Lines from order items: products only, whole quantities, prices rounded.
const lines = onlineSaleLines([
  {
    product_id: "prod_1",
    variant_id: "var_1",
    product_title: "Gorra",
    quantity: 2,
    unit_price: "12.5",
  },
  { product_id: null, quantity: 1, unit_price: 3 },
  { product_id: "prod_2", title: "Bolso", quantity: 0, unit_price: 9 },
  { product_id: "prod_3", title: "Cinto", variant_sku: "C-1", quantity: "1", unit_price: 7.005 },
]);
assert.deepEqual(lines, [
  {
    product_id: "prod_1",
    variant_id: "var_1",
    title: "Gorra",
    sku: null,
    quantity: 2,
    unit_price: 12.5,
  },
  {
    product_id: "prod_3",
    variant_id: null,
    title: "Cinto",
    sku: "C-1",
    quantity: 1,
    unit_price: 7.01,
  },
]);
assert.equal(saleTotal(lines), 32.01);

// Reversal cancels what was earned, per product.
assert.deepEqual(
  reversalEntries([
    { kind: "earned", amount: "1.25", product_id: "prod_1", units: 2 },
    { kind: "earned", amount: 3, product_id: "prod_3", units: 1 },
  ]),
  [
    { kind: "reversed", amount: 1.25, product_id: "prod_1", units: 2 },
    { kind: "reversed", amount: 3, product_id: "prod_3", units: 1 },
  ],
);
// Idempotent: what was already reversed is not reversed again.
assert.deepEqual(
  reversalEntries([
    { kind: "earned", amount: 1.25, product_id: "prod_1", units: 2 },
    { kind: "reversed", amount: -1.25, product_id: "prod_1", units: 2 },
  ]),
  [],
);
// Partial earlier reversal leaves only the rest.
assert.deepEqual(
  reversalEntries([
    { kind: "earned", amount: 5, product_id: "prod_1", units: 4 },
    { kind: "reversed", amount: 2, product_id: "prod_1", units: 2 },
  ]),
  [{ kind: "reversed", amount: 3, product_id: "prod_1", units: 2 }],
);
// Nothing earned (no rule, or a cumulative threshold not reached) → nothing to reverse.
assert.deepEqual(reversalEntries([]), []);

// Reversal note
assert.equal(parseReversalNote({ note: "  Devuelto en tienda " }), "Devuelto en tienda");
assert.equal(parseReversalNote({ note: "   " }), null);
assert.equal(parseReversalNote(undefined), null);
assert.equal(parseReversalNote({ note: "x".repeat(400) })?.length, 300);

// Use historical awards (including a fixed threshold award) even after a rule changes.
// Two variants of one product share ledger entries, but only one has been returned.
const [blue, red] = onlineSaleLines([
  { id: "blue", product_id: "p", variant_id: "b", quantity: 3, unit_price: 10 },
  { id: "red", product_id: "p", variant_id: "r", quantity: 1, unit_price: 20 },
]);
const credited = [
  { ...blue, commission: 1 },
  { ...red, commission: 3 },
];
const ledger: LedgerEntry[] = [
  { kind: "earned", amount: 1, product_id: "p", units: 3 },
  { kind: "earned", amount: 3, product_id: "p", units: 1 },
  { kind: "withdrawn", amount: 4 },
];
const receipt = (id: string, units = 1, item = "blue"): SaleReturn => ({
  id,
  status: "received",
  items: [{ item_id: item, received_quantity: units }],
});
for (const status of ["canceled", "requested", "open"]) {
  assert.equal(receivedSaleAdjustment(credited, [{ ...receipt("r"), status }], ledger), null);
}
const firstReceipt = { ...receipt("1"), status: "partially_received" };
const first = receivedSaleAdjustment(credited, [firstReceipt, firstReceipt], ledger)!;
assert.equal(first.lines[0].original_quantity, 3);
assert.equal(first.lines[0].original_commission, 1);
assert.equal(first.lines[0].quantity, 2);
assert.equal(first.lines[0].commission, 0.67);
assert.deepEqual(first.lines[1], credited[1]);
assert.equal(first.total, 40);
assert.deepEqual(first.entries, [{ kind: "reversed", product_id: "p", amount: 0.33, units: 1 }]);
ledger.push(...first.entries);
assert.equal(receivedSaleAdjustment(first.lines, [firstReceipt], ledger), null);
assert.deepEqual(receivedSaleAdjustment(credited, [firstReceipt], ledger)?.entries, []);

const receipts = [firstReceipt, receipt("2")];
const second = receivedSaleAdjustment(first.lines, receipts, ledger)!;
assert.equal(second.entries[0].amount, 0.34);
ledger.push(...second.entries);
const third = receivedSaleAdjustment(second.lines, [...receipts, receipt("3")], ledger)!;
assert.equal(third.entries[0].amount, 0.33);
assert.equal(third.total, 20);
assert.equal(third.status, "paid");
ledger.push(...third.entries);
const final = receivedSaleAdjustment(
  third.lines,
  [receipt("all", 3), receipt("red", 1, "red")],
  ledger,
)!;
assert.equal(final.total, 0);
assert.equal(final.status, "reversed");
assert.deepEqual(final.entries, [{ kind: "reversed", product_id: "p", amount: 3, units: 1 }]);
assert.deepEqual(reversalEntries([...ledger, ...final.entries]), []);
assert.throws(() => receivedSaleAdjustment(credited, [receipt("bad", 4)], ledger), /supera/);

// Pre-AG-192 snapshots lack item_id. Only match an unambiguous original order line.
const legacy = [{ ...blue, item_id: undefined, commission: 0 }];
const orderItem = { ...blue, id: "blue" };
const matched = receivedSaleAdjustment(legacy, [receipt("old", 3)], [], [orderItem])!;
assert.equal(matched.lines[0].item_id, "blue");
assert.equal(matched.status, "reversed");
assert.deepEqual(matched.entries, []);
assert.throws(
  () =>
    receivedSaleAdjustment(
      legacy,
      [receipt("old")],
      [],
      [orderItem, { ...orderItem, id: "duplicate" }],
    ),
  /identificar/,
);
console.log("sales-commissions online: ok");

// AG-214: with a coupon the agent earns on what the buyer paid, also after a partial return.
const [discounted] = onlineSaleLines([
  {
    id: "sale",
    product_id: "p",
    quantity: 3,
    unit_price: 10,
    adjustments: [{ amount: "4" }, { amount: 2 }, null],
  },
]);
assert.equal(discounted.unit_price, 10);
assert.equal(discounted.discount, 6);
assert.equal(saleTotal([discounted]), 24);
const partial = receivedSaleAdjustment(
  [{ ...discounted, commission: 2.4 }],
  [receipt("c1", 1, "sale")],
  [{ kind: "earned", amount: 2.4, product_id: "p", units: 3 }],
)!;
assert.equal(partial.total, 16);
assert.equal(partial.lines[0].commission, 1.6);
const gone = receivedSaleAdjustment(
  partial.lines,
  [receipt("c1", 1, "sale"), receipt("c2", 2, "sale")],
  [{ kind: "earned", amount: 1.6, product_id: "p", units: 2 }],
)!;
assert.equal(gone.total, 0);
// A discount never exceeds the line, and without one the line keeps its shape.
const [free, plain] = onlineSaleLines([
  { product_id: "p", quantity: 1, unit_price: 5, adjustments: [{ amount: 9 }] },
  { product_id: "p", quantity: 1, unit_price: 5, adjustments: [] },
]);
assert.equal(saleTotal([free]), 0);
assert.equal("discount" in plain, false);
