import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/order-lock")) return next(specifier + ".ts", context);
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
