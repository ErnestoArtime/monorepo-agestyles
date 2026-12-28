import assert from "node:assert/strict";
import { test } from "node:test";
import { lineDiscount } from "../src/lib/line-discount.ts";

const discounts = new Map([
  [
    "offer_1",
    {
      offer_id: "offer_1",
      price: 20,
      sale: { amount: 16, before: 20, starts_at: null, ends_at: "2027-01-06T04:59:59.000Z" },
      tiers: [{ min_quantity: 10, amount: 12 }],
    },
  ],
]);
const line = (quantity: number, unit_price: number) => ({
  quantity,
  unit_price,
  metadata: { offer_id: "offer_1" },
});

test("a cart line explains the price it was charged", () => {
  assert.deepEqual(lineDiscount(line(2, 16), discounts), {
    before: 40,
    note: "-20 % · Hasta el 5 ene",
  });
  assert.deepEqual(lineDiscount(line(10, 12), discounts), {
    before: 200,
    note: "-40 % · Precio por cantidad",
  });
});

test("a sale whose end the store hides is still a sale", () => {
  const row = discounts.get("offer_1")!;
  const hidden = new Map([["offer_1", { ...row, sale: { ...row.sale, hide_end: true as const } }]]);
  assert.equal(lineDiscount(line(2, 16), hidden)?.note, "-20 %");
});

test("it says nothing when the cart charges something else", () => {
  assert.equal(lineDiscount(line(2, 20), discounts), null);
  assert.equal(lineDiscount(line(10, 16), discounts), null);
  assert.equal(lineDiscount({ quantity: 1, unit_price: 16 }, discounts), null);
});
