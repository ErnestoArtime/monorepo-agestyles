import assert from "node:assert/strict";
import test from "node:test";
import {
  checkoutAmounts,
  checkoutSnapshot,
  appliedCouponCode,
} from "../src/lib/checkout-summary.ts";

const cart = { item_subtotal: 100, shipping_total: 20, total: 120 };

test("checkout does not present stale shipping and total before committing shipment", () => {
  assert.deepEqual(checkoutAmounts(cart, false, []), {
    subtotal: 100,
    shipping: undefined,
    total: undefined,
  });
});

test("choosing the delivery shows its price and the total at once", () => {
  assert.equal(
    checkoutAmounts({ item_subtotal: 100, item_total: 92.5 }, false, [3, 2]).total,
    97.5,
  );
  assert.equal(checkoutAmounts({ item_total: 92.5 }, false, [3, null]).total, undefined);
  assert.deepEqual(checkoutAmounts({ item_subtotal: 100 }, false, [3, 2]), {
    subtotal: 100,
    shipping: 5,
    total: undefined,
  });
  assert.equal(checkoutAmounts(cart, false, [3, null]).shipping, undefined);
  assert.equal(checkoutAmounts(cart, false, [0]).shipping, 0);
});

test("one pending seller or a missing server amount prevents a definitive total", () => {
  assert.deepEqual(checkoutAmounts(cart, true, [20, null]), {
    subtotal: 100,
    shipping: undefined,
    total: undefined,
  });
  assert.equal(checkoutAmounts({ ...cart, total: null }, true, [20]).total, undefined);
  assert.equal(checkoutAmounts(cart, true, []).total, undefined);
});

test("uses server totals after shipping, including free pickup", () => {
  assert.deepEqual(checkoutAmounts({ ...cart, shipping_total: 0, total: 92 }, true, [0]), {
    subtotal: 100,
    shipping: 0,
    total: 92,
  });
});

test("payment requires the same quantities, prices, discounts, contact and totals seen at checkout", () => {
  const first = { id: "a", quantity: 1, unit_price: 50 };
  const second = { id: "b", quantity: 2, unit_price: 25 };
  const current = { ...cart, items: [first, second], shipping_address: { city: "Playa" } };
  const snapshot = (changes = {}) => checkoutSnapshot({ ...current, ...changes } as never);
  assert.equal(snapshot(), snapshot({ items: [second, first] }));
  for (const changes of [
    { items: [{ ...first, unit_price: 49 }, second] },
    { items: [{ ...first, quantity: 2 }, second] },
    { total: 130 },
    { shipping_total: 30 },
    { promotions: [{ code: "a~JULIO" }] },
    { shipping_address: { city: "Cerro" } },
    { billing_address: { first_name: "Ana" } },
  ])
    assert.notEqual(snapshot(), snapshot(changes));
});

test("automatic promotions never hide the coupon entry or a store coupon", () => {
  const automatic = { code: "SALE", is_automatic: true };
  assert.equal(appliedCouponCode([automatic]), null);
  assert.equal(appliedCouponCode([automatic, { code: "store~HOLA5" }]), "HOLA5");
});
