import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (/\/order-(lock|cancel|reason)$/.test(specifier)) return next(specifier + ".ts", context);
    if (specifier.endsWith("/cancel-order-fulfillment"))
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const cancelOrderFulfillmentWorkflow=scope=>scope.undo",
      };
    if (specifier === "@medusajs/medusa/core-flows") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const cancelOrderWorkflow=scope=>scope.workflow",
      };
    }
    return next(specifier, context);
  },
});
const { POST } = await import("../src/api/vendor/agestyles/orders/[id]/cancel/route.ts");
const { cancelOrder } = await import("../src/lib/order-cancel.ts");
hooks.deregister();

function fixture() {
  const calls = [];
  const payment = { id: "p", provider_id: "pp_system_default", captures: [], refunds: [] };
  const cartPayment = { id: "cart_pc", status: "authorized", payments: [payment] };
  const order = {
    id: "order_a",
    status: "pending",
    cart: { payment_collection: cartPayment },
    payment_collections: [],
    fulfillments: [],
  };
  const rows = {
    order_seller: [{ seller_id: "shop_a" }],
    order: [order],
    order_payment_collection: [],
  };
  const proofs = [];
  let queue = Promise.resolve();
  const services = {
    [Modules.LOCKING]: {
      execute(key, run) {
        assert.equal(key, "agestyles-order:order_a");
        queue = queue.then(run);
        return queue;
      },
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph({ entity, filters, fields }) {
        if (entity === "order_seller") assert.deepEqual(filters, { order_id: order.id });
        if (entity === "order") {
          assert.deepEqual(filters, { id: order.id, is_draft_order: false });
          assert(fields.includes("cart.payment_collection.payments.captures.id"));
          assert(fields.includes("payment_collections.payments.captures.id"));
        }
        if (entity === "order_payment_collection")
          assert.deepEqual(filters, {
            payment_collection_id: order.payment_collections.map((pc) => pc.id),
          });
        return { data: rows[entity] };
      },
    },
    [Modules.ORDER]: {
      async updateOrders(id, data) {
        calls.push({ id, ...data });
      },
    },
    agestylesManualPayments: {
      listManualPayments(filters) {
        assert.deepEqual(filters, { order_id: order.id, status: ["pending", "verified"] });
        return proofs.filter(({ status }) => filters.status.includes(status));
      },
    },
  };
  const req = {
    params: { id: order.id },
    auth_context: { actor_id: "member" },
    seller_context: { seller_id: "shop_a" },
    permissions_enforced: true,
    permissions: { orders: "manage" },
    body: { order_id: "order_b", seller_id: "shop_b" },
    scope: {
      resolve: (key) => services[key],
      workflow: {
        async run({ input }) {
          calls.push(input);
          order.status = "canceled";
        },
      },
    },
  };
  const submit = async () => {
    let result;
    await POST(req, {
      json: (body) => {
        result = body;
      },
    });
    return result;
  };
  return { req, rows, order, cartPayment, payment, proofs, calls, submit };
}

test("two simultaneous requests cancel only the selected store's order once", async () => {
  const { submit, calls, proofs, cartPayment } = fixture();
  proofs.push({ status: "rejected" });
  const result = await Promise.all([submit(), submit()]);
  assert.deepEqual(
    result,
    [true, false].map((changed) => ({ changed, order_id: "order_a", status: "canceled" })),
  );
  assert.deepEqual(calls, [{ order_id: "order_a", canceled_by: "shop_a" }]);
  assert.equal(cartPayment.status, "authorized");
});

test("cancel requires authenticated management and unambiguous ownership", async () => {
  const { UNAUTHORIZED, FORBIDDEN, NOT_FOUND } = MedusaError.Types;
  for (const [type, change] of [
    [UNAUTHORIZED, ({ req }) => delete req.auth_context],
    [UNAUTHORIZED, ({ req }) => delete req.seller_context],
    [FORBIDDEN, ({ req }) => (req.permissions_enforced = false)],
    [FORBIDDEN, ({ req }) => (req.permissions.orders = "edit")],
    [FORBIDDEN, ({ req }) => (req.permissions.orders = "view")],
    [NOT_FOUND, ({ rows }) => (rows.order_seller = [])],
    [NOT_FOUND, ({ rows }) => rows.order_seller.push({ seller_id: "shop_b" })],
    [NOT_FOUND, ({ req }) => (req.seller_context.seller_id = "shop_b")],
    [NOT_FOUND, ({ rows }) => (rows.order = [])],
  ]) {
    const data = fixture();
    change(data);
    await assert.rejects(data.submit(), { type });
    assert.deepEqual(data.calls, []);
  }
});

test("proofs, active fulfillments and any capture on the order or cart prevent cancellation", async () => {
  for (const change of [
    ({ order }) => (order.status = "completed"),
    ({ order }) => (order.metadata = { pos_payment_method: "cash" }),
    ({ order }) => order.fulfillments.push({ canceled_at: null }),
    ({ proofs }) => proofs.push({ status: "verified" }),
    ({ proofs }) => proofs.push({ status: "pending" }),
    ({ cartPayment }) => (cartPayment.status = "completed"),
    ({ cartPayment }) => (cartPayment.captured_amount = "0.01"),
    ({ payment }) => (payment.captured_at = new Date()),
    ({ payment }) => payment.captures.push({ id: "cap" }),
    ({ payment }) => payment.refunds.push({ id: "ref" }),
    ({ payment }) => (payment.provider_id = "external"),
    ({ order }) => order.payment_collections.push({ id: "own", status: "partially_captured" }),
    ({ order, cartPayment, rows }) => {
      order.payment_collections.push(cartPayment);
      rows.order_payment_collection.push({
        order_id: order.id,
        payment_collection_id: cartPayment.id,
      });
    },
    ({ order, rows }) => {
      order.payment_collections.push({ id: "legacy", status: "authorized" });
      rows.order_payment_collection.push({ order_id: "order_b", payment_collection_id: "legacy" });
    },
  ]) {
    const data = fixture();
    change(data);
    await assert.rejects(data.submit(), { type: MedusaError.Types.NOT_ALLOWED });
    assert.deepEqual(data.calls, []);
  }
});

function prepared() {
  const data = fixture();
  data.rows.stock_location_seller = [{ stock_location_id: "warehouse" }];
  data.order.items = [
    {
      id: "line",
      offer: {
        seller_id: "shop_a",
        inventory_item_link: [
          { inventory_item: { id: "unit", location_levels: [{ location_id: "warehouse" }] } },
        ],
      },
    },
  ];
  data.order.fulfillments = [
    {
      id: "parcel",
      location_id: "warehouse",
      items: [{ line_item_id: "line", inventory_item_id: "unit" }],
    },
  ];
  data.req.scope.undo = {
    async run({ input }) {
      data.calls.push(input);
      data.order.fulfillments[0].canceled_at = new Date();
    },
  };
  return data;
}
test("undo preparation once before releasing the order reservations", async () => {
  const data = prepared();
  await Promise.all([data.submit(), data.submit()]);
  assert.deepEqual(data.calls, [
    { order_id: "order_a", fulfillment_id: "parcel" },
    { order_id: "order_a", canceled_by: "shop_a" },
  ]);
});
test("reject dispatched, unlinked, paid or foreign preparations before undoing anything", async () => {
  for (const change of [
    (d) => (d.order.fulfillments[0].shipped_at = new Date()),
    (d) => (d.order.fulfillments[0].delivered_at = new Date()),
    (d) => (d.order.fulfillments[0].items[0].inventory_item_id = "other"),
    (d) => (d.order.items[0].offer.seller_id = "shop_b"),
    (d) => (d.rows.stock_location_seller = []),
    (d) => d.proofs.push({ status: "verified" }),
  ]) {
    const data = prepared();
    change(data);
    await assert.rejects(data.submit(), { type: MedusaError.Types.NOT_ALLOWED });
    assert.deepEqual(data.calls, []);
  }
});

test("the reason is kept in the order before canceling it, and a bad one stops it", async () => {
  const data = fixture();
  data.req.body = { reason: "  No queda esa talla " };
  await data.submit();
  const [saved, canceled] = data.calls;
  assert.equal(saved.id, "order_a");
  const { at, ...said } = saved.metadata.agestyles_cancellation;
  assert.deepEqual(said, { reason: "No queda esa talla", by: "store" });
  assert(Number.isFinite(Date.parse(at)));
  assert.deepEqual(canceled, { order_id: "order_a", canceled_by: "shop_a" });
  for (const reason of ["a", "x".repeat(241), 7]) {
    const wrong = fixture();
    wrong.req.body = { reason };
    await assert.rejects(wrong.submit(), { type: MedusaError.Types.INVALID_DATA });
    assert.deepEqual(wrong.calls, []);
  }
  const paid = fixture();
  paid.req.body = { reason: "Ya no lo quiere" };
  paid.proofs.push({ status: "verified" });
  await assert.rejects(paid.submit(), { type: MedusaError.Types.NOT_ALLOWED });
  assert.deepEqual(paid.calls, []);
});

test("a buyer cancels only their own order before it is prepared; the administration, any", async () => {
  const buyer = { id: "cus_a", customerId: "cus_a" };
  const { NOT_FOUND, NOT_ALLOWED } = MedusaError.Types;
  const own = fixture();
  own.order.customer_id = "cus_a";
  assert.equal(await cancelOrder(own.req.scope, "order_a", buyer), true);
  const foreign = fixture();
  foreign.order.customer_id = "cus_b";
  await assert.rejects(cancelOrder(foreign.req.scope, "order_a", buyer), { type: NOT_FOUND });
  const prepared = fixture();
  prepared.order.customer_id = "cus_a";
  prepared.order.fulfillments.push({ id: "ful_a", canceled_at: null });
  await assert.rejects(cancelOrder(prepared.req.scope, "order_a", buyer), { type: NOT_ALLOWED });
  assert.deepEqual([...foreign.calls, ...prepared.calls], []);
  const admin = fixture();
  assert.equal(await cancelOrder(admin.req.scope, "order_a", { id: "user_a" }), true);
  assert.deepEqual(admin.calls, [{ order_id: "order_a", canceled_by: "user_a" }]);
});
