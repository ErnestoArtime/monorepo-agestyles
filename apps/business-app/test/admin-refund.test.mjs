import assert from "node:assert/strict";
import test from "node:test";
import { refundDue } from "../lib/admin-refund.ts";

const paid = (amount, currency_code = "usd") => ({ id: "mpay_1", amount, currency_code });
const order = (change = {}) => ({
  id: "order_1",
  status: "completed",
  proof: "verified",
  payment_status: "authorized",
  currency_code: "usd",
  total: 0,
  payment: paid(7),
  ...change,
});

test("an order returned after being paid says how much is to be given back", () => {
  assert.deepEqual(refundDue(order()), { amount: 7, paid: 7, currency: "usd" });
  assert.equal(refundDue(order({ total: 4.5 })).amount, 2.5);
  // In pesos, at the rate agreed for that order.
  const cup = { payment: paid(3500, "cup"), metadata: { agestyles_settlement: { rate: 500 } } };
  assert.deepEqual(refundDue(order({ ...cup, total: 2 })), {
    amount: 2500,
    paid: 3500,
    currency: "cup",
  });
});

test("nothing is said without a return, without a payment or when it was already given back", () => {
  const cup = (rate) => ({
    payment: paid(3499, "cup"),
    total: 7,
    metadata: { agestyles_settlement: { rate } },
  });
  for (const change of [
    { total: 7 },
    { proof: "pending" },
    { payment: undefined },
    { voided: { by: "Ana", at: "2027-01-01" } },
    { status: "canceled" },
    { payment_status: "refunded" },
    { total: undefined },
    // Rounding of the change, and pesos with no agreed rate to compare with.
    cup(500),
    cup(undefined),
  ])
    assert.equal(refundDue(order(change)), null);
});
