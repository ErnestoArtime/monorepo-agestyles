import assert from "node:assert/strict";
import test from "node:test";
import {
  shippingOptionAvailable,
  shippingPlan,
  shippingMatches,
} from "../src/lib/shipping-plan.ts";

const selected = { a: "a-pickup", b: "b-delivery" };
const quote = {
  key: "cart/Playa",
  revision: 1,
  sellerIds: ["a", "b"],
  options: { a: [{ id: "a-pickup", amount: 0 }], b: [{ id: "b-delivery", amount: 20 }] },
};

test("does not return any writes when the same method is unavailable in the new municipality", () => {
  const changed = {
    ...quote,
    key: "cart/Cerro",
    options: {
      ...quote.options,
      b: [{ id: "b-delivery", delivery_unavailable: "outside_municipality" }],
    },
  };
  assert.equal(shippingPlan(quote, changed.key, 1, selected), null);
  assert.equal(shippingPlan(changed, changed.key, 1, selected), null);
});

test("a new request invalidates the previous success even if the refresh fails", () => {
  assert.equal(shippingPlan(quote, quote.key, 2, selected), null);
  assert.equal(shippingPlan(null, quote.key, 2, selected), null);
});

test("a seller missing from the response or from the selections blocks the whole batch", () => {
  assert.equal(
    shippingPlan({ ...quote, options: { a: quote.options.a } }, quote.key, 1, selected),
    null,
  );
  assert.equal(shippingPlan(quote, quote.key, 1, { a: selected.a }), null);
  assert.equal(shippingPlan({ ...quote, sellerIds: null }, quote.key, 1, selected), null);
});

test("supports free pickup and validates all sellers before supplying a plan", () => {
  assert.deepEqual(shippingPlan(quote, quote.key, 1, selected), [
    { id: "a-pickup", amount: 0 },
    { id: "b-delivery", amount: 20 },
  ]);
});

test("a current priced option with insufficient inventory blocks every seller before writes", () => {
  const shortage = { id: "b-delivery", amount: 20, insufficient_inventory: true };
  const fresh = {
    ...quote,
    options: {
      a: [{ id: "a-pickup", amount: 0 }],
      b: [shortage, { id: "b-pickup", amount: 0, insufficient_inventory: false }],
    },
  };
  assert.equal(shippingOptionAvailable(shortage), false);
  assert.equal(shippingOptionAvailable(fresh.options.a[0]), true);
  assert.equal(shippingPlan(fresh, fresh.key, fresh.revision, selected), null);
  assert.deepEqual(
    shippingPlan(fresh, fresh.key, fresh.revision, { ...selected, b: "b-pickup" })?.map(
      (option) => option.id,
    ),
    ["a-pickup", "b-pickup"],
  );
});

test("a missing or invalid tariff blocks checkout, while free pickup is valid", () => {
  for (const amount of [null, undefined, -1, NaN, Infinity]) {
    assert.equal(shippingOptionAvailable({ id: "delivery", amount }), false);
  }
  assert.equal(shippingOptionAvailable({ id: "pickup", amount: 0 }), true);
  assert.equal(
    shippingPlan({ ...quote, options: { a: quote.options.a, b: quote.options.a } }, quote.key, 1, {
      a: "a-pickup",
      b: "a-pickup",
    }),
    null,
  );
});
test("shipping cannot be changed or repriced without a new confirmation", () => {
  const plan = shippingPlan(quote, quote.key, 1, selected)!;
  const pickup = { shipping_option_id: "a-pickup", amount: 0 };
  const delivery = { shipping_option_id: "b-delivery", amount: 20 };
  assert.equal(shippingMatches(plan, [delivery, pickup]), true);
  assert.equal(shippingMatches(plan, [pickup]), false);
  assert.equal(shippingMatches(plan, [pickup, { ...delivery, amount: 30 }]), false);
  assert.equal(shippingMatches(plan, [delivery, delivery]), false);
});
