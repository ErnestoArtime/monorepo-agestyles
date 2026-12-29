import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(name === "./coupon-scope-rules" ? `${name}.ts` : name, context),
});
const {
  applyCoupon,
  brokenCoupons,
  recheckCoupons,
  removeCoupons,
  storeKey,
  validateCheckoutCoupons,
} = await import("../src/lib/coupons.ts");
hooks.deregister();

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

function scopeWith({
  coupons = [record()],
  lines,
  orders = [],
  used = 0,
  completed_at = null,
  status = "active",
  promotions = [],
  customer_id = "cus_1",
  customer = { has_account: true },
}) {
  const sellers = {
    sel_shop: { id: "sel_shop", metadata: { agestyles_coupons: coupons } },
    sel_other: { id: "sel_other", metadata: null },
  };
  return {
    resolve: () => ({
      graph: async ({ entity, filters, pagination }) => {
        if (entity === "cart") {
          return {
            data: [
              {
                id: "cart_1",
                customer_id,
                customer,
                completed_at,
                promotions,
                email: null,
                items: lines,
              },
            ],
          };
        }
        if (entity === "offer") {
          const owner = { offer_a: "sel_shop", offer_b: "sel_other" };
          return { data: filters.id.map((id) => ({ id, seller_id: owner[id] })) };
        }
        if (entity === "seller") return { data: [sellers[filters.id]] };
        if (entity === "promotion")
          return { data: [{ id: "promo_1", used, status, code: stored }] };
        if (entity === "order")
          return { data: orders.slice(pagination.skip, pagination.skip + pagination.take) };
        return { data: [] };
      },
    }),
  };
}
const line = (offer_id, unit_price, quantity = 1) => ({
  quantity,
  unit_price,
  metadata: { offer_id },
  offer: { seller_id: offer_id === "offer_a" ? "sel_shop" : "sel_other" },
});
const apply = (scope, code = "hola5") => applyCoupon(scope, { cart_id: "cart_1", code }, "cus_1");
const rejects = (promise, pattern) =>
  assert.rejects(promise, (error) => error.type === "invalid_data" && pattern.test(error.message));

test("a coupon of some products needs one of them in the cart", async () => {
  const scope = scopeWith({
    coupons: [record({ product_ids: ["prod_z"] })],
    lines: [line("offer_a", 30)],
  });
  const { graph } = scope.resolve();
  scope.resolve = () => ({
    graph: async (input) =>
      input.entity === "store"
        ? { data: [{ id: "store", metadata: null }] }
        : input.entity === "offer"
          ? { data: [{ id: "offer_z", product_id: "prod_z" }] }
          : graph(input),
  });
  await rejects(apply(scope), /algunos productos/);
});

test("an authorized cart rejects an invalid coupon code or missing cart ID", async () => {
  await rejects(apply(scopeWith({ lines: [line("offer_a", 30)] }), "x"), /código/);
  await rejects(
    applyCoupon(scopeWith({ lines: [] }), { cart_id: undefined, code: "HOLA5" }, "cus_1"),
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

const hiddenCart = (error) => error.type === "not_found" && error.message === "Cart not found.";

test("coupon operations require the owner for an account cart", async () => {
  const scope = scopeWith({ lines: [] });
  for (const actorId of [null, "cus_other"]) {
    await assert.rejects(
      applyCoupon(scope, { cart_id: "cart_1", code: "HOLA5" }, actorId),
      hiddenCart,
    );
    await assert.rejects(removeCoupons(scope, "cart_1", actorId), hiddenCart);
    await assert.rejects(recheckCoupons(scope, "cart_1", actorId), hiddenCart);
  }
});

test("an unresolved customer relation does not grant guest access", async () => {
  const scope = scopeWith({ lines: [], customer: null });
  await assert.rejects(removeCoupons(scope, "cart_1", null), hiddenCart);
});

test("guest carts with or without an email profile reach the coupon rules", async () => {
  for (const profile of [
    { customer_id: null, customer: null },
    { customer_id: "cus_guest", customer: { has_account: false } },
  ]) {
    const scope = scopeWith({ ...profile, lines: [] });
    await rejects(
      applyCoupon(scope, { cart_id: "cart_1", code: "HOLA5" }, null),
      /no es de ninguna tienda/,
    );
  }
});

const discounted = (price, offer = "offer_a") => ({
  ...line(offer, price),
  adjustments: [{ code: stored, promotion_id: "promo_1" }],
});
const checkout = (items, scope = {}, cart = {}) =>
  validateCheckoutCoupons(scopeWith(scope), { customer: { id: "cus_1" }, items, ...cart });

test("checkout rechecks the issuing store minimum after changing quantities", async () => {
  await rejects(checkout([discounted(12), line("offer_b", 100)]), /compra mínima/);
  await checkout([discounted(12), discounted(8)]);
  await rejects(checkout([discounted(30), discounted(10, "offer_b")]), /no corresponde/);
});

test("checkout rejects expired, inactive and exhausted coupons and checks the final buyer", async () => {
  const items = [discounted(30)];
  await rejects(
    checkout(items, { coupons: [record({ ends_at: "2020-01-01T00:00:00.000Z" })] }),
    /venció/,
  );
  await rejects(checkout(items, { status: "inactive" }), /disponible/);
  await rejects(checkout(items, { coupons: [record({ active: false })] }), /pausado/);
  await rejects(checkout(items, { coupons: [record({ max_uses: 1 })], used: 1 }), /agotó/);
  const orders = [
    ...Array(501).fill({ status: "completed", items: [] }),
    { status: "completed", items },
  ];
  await rejects(checkout(items, { orders }), /Ya usaste/);
  await rejects(
    checkout(items, { orders }, { customer: null, email: "buyer@example.com" }),
    /Ya usaste/,
  );
});

test("ordinary promotions and retries of a completed order do not need coupon checks", async () => {
  await checkout([{ adjustments: [{ code: "AUTOMATIC" }] }]);
  await checkout([discounted(1)], {}, { completed_at: "2026-01-01" });
  await rejects(apply(scopeWith({ completed_at: "2026-01-01", lines: [] })), /ya tiene/);
  await rejects(
    removeCoupons(scopeWith({ completed_at: "2026-01-01", lines: [] }), "cart_1", "cus_1"),
    /ya tiene/,
  );
});

test("removing a coupon leaves ordinary and automatic promotions untouched", async () => {
  const promotions = [{ code: "SALE" }, { code: "SALE~AUTO", is_automatic: true }];
  assert.deepEqual(await removeCoupons(scopeWith({ lines: [], promotions }), "cart_1", "cus_1"), {
    applied: null,
  });
});

test("cart edits and checkout check linked coupons even when the discount line disappears", async () => {
  const promotions = [{ id: "promo_1", code: stored }];
  const scope = scopeWith({ lines: [line("offer_a", 20)], promotions });
  const items = [line("offer_a", 12), line("offer_b", 100)];
  const [broken] = await brokenCoupons(scope, { items, promotions });
  assert.equal(broken.code, "HOLA5");
  assert.match(broken.message, /compra mínima/);
  await rejects(checkout(items, {}, { promotions: [{ id: "promo_1" }] }), /compra mínima/);
  assert.deepEqual(await recheckCoupons(scope, "cart_1", "cus_1"), { removed: [] });
  const removedStore = await brokenCoupons(scope, { items: [line("offer_b", 100)], promotions });
  assert.equal(removedStore[0].stored, stored);
  assert.deepEqual(
    await brokenCoupons(scope, {
      items,
      promotions: [{ id: "promo_1", code: stored, is_automatic: true }],
    }),
    [],
  );
});
