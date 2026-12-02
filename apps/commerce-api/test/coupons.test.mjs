import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCoupon, storeKey } from "../src/lib/coupons.ts";

/** Only the rejections run here: they happen before Medusa's workflows, which need a real API. */
const record = (extra = {}) => ({
  code: "HOLA5",
  kind: "percent",
  value: 5,
  min_subtotal: 20,
  starts_at: null,
  ends_at: null,
  max_uses: null,
  per_buyer: 1,
  promotion_id: "promo_1",
  active: true,
  ...extra,
});
const stored = `${storeKey("sel_shop")}~HOLA5`;

function scopeWith({ coupons = [record()], lines, orders = [], used = 0 }) {
  const sellers = {
    sel_shop: { id: "sel_shop", metadata: { agestyles_coupons: coupons } },
    sel_other: { id: "sel_other", metadata: null },
  };
  return {
    resolve: () => ({
      graph: async ({ entity, filters }) => {
        if (entity === "cart") {
          return { data: [{ id: "cart_1", customer_id: "cus_1", email: null, items: lines }] };
        }
        if (entity === "offer") {
          const owner = { offer_a: "sel_shop", offer_b: "sel_other" };
          return { data: filters.id.map((id) => ({ id, seller_id: owner[id] })) };
        }
        if (entity === "seller") return { data: [sellers[filters.id]] };
        if (entity === "promotion") return { data: [{ id: "promo_1", used }] };
        if (entity === "order") return { data: orders };
        return { data: [] };
      },
    }),
  };
}
const line = (offer_id, unit_price, quantity = 1) => ({
  quantity,
  unit_price,
  metadata: { offer_id },
});
const apply = (scope, code = "hola5") => applyCoupon(scope, { cart_id: "cart_1", code });
const rejects = (promise, pattern) =>
  assert.rejects(promise, (error) => error.type === "invalid_data" && pattern.test(error.message));

test("a code that is not valid is rejected before looking anything up", async () => {
  await rejects(apply(scopeWith({ lines: [line("offer_a", 30)] }), "x"), /código/);
  await rejects(
    applyCoupon(scopeWith({ lines: [] }), { cart_id: undefined, code: "HOLA5" }),
    /carrito/,
  );
});

test("a code from a store that is not in the cart is rejected", async () => {
  await rejects(apply(scopeWith({ lines: [line("offer_b", 50)] })), /no es de ninguna tienda/);
});

test("a paused coupon is not found", async () => {
  const scope = scopeWith({ coupons: [record({ active: false })], lines: [line("offer_a", 50)] });
  await rejects(apply(scope), /no existe/);
});

test("the minimum counts only that store's products", async () => {
  // 15 from the coupon's store + 100 from another store: still under the 20 minimum.
  const scope = scopeWith({ lines: [line("offer_a", 15), line("offer_b", 100)] });
  await rejects(apply(scope), /compra mínima de 20 USD/);
});

test("a buyer who already used it, and an exhausted coupon, are rejected", async () => {
  const used = [{ id: "ord_1", status: "completed", items: [{ adjustments: [{ code: stored }] }] }];
  await rejects(apply(scopeWith({ lines: [line("offer_a", 30)], orders: used })), /Ya usaste/);
  const exhausted = scopeWith({
    coupons: [record({ max_uses: 3 })],
    lines: [line("offer_a", 30)],
    used: 3,
  });
  await rejects(apply(exhausted), /agotó/);
});

test("a canceled order does not count as a use", async () => {
  const canceled = [
    { id: "ord_1", status: "canceled", items: [{ adjustments: [{ code: stored }] }] },
  ];
  // It passes every rule, so it reaches the Medusa workflow, which this test has no API for.
  await assert.rejects(
    () => apply(scopeWith({ lines: [line("offer_a", 30)], orders: canceled })),
    (error) => error.type !== "invalid_data",
  );
});
