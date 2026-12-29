import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/order-cancel"))
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const CANCELLATION_KEY='agestyles_cancellation';export const cancelOrder=(scope,...args)=>scope.cancel(...args)",
      };
    if (/^\.\.?\/.*(buyer-order|buyer-order-rules|notifications)$/.test(specifier))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { GET } = await import("../src/api/store/agestyles/orders/[id]/route.ts");
const { POST } = await import("../src/api/store/agestyles/orders/[id]/cancel/route.ts");
hooks.deregister();

function request(auth_context, { order, proofs = [], body } = {}) {
  const calls = [];
  const sent = {};
  const scope = {
    resolve: (key) =>
      key === ContainerRegistrationKeys.QUERY
        ? {
            graph: async ({ filters }) => ({
              data: order && filters.customer_id === order.customer_id ? [order] : [],
            }),
          }
        : { listManualPayments: async () => proofs },
    cancel: async (...args) => {
      calls.push(args);
      return calls.length === 1;
    },
  };
  const res = { setHeader: () => undefined, json: (data) => Object.assign(sent, data) };
  return { req: { params: { id: "order_1" }, auth_context, body, scope }, res, sent, calls };
}
const ana = { actor_id: "cus_ana", actor_type: "customer" };
const order = {
  customer_id: "cus_ana",
  status: "pending",
  metadata: {
    delivery_note: "Tocar en el 2.º",
    agestyles_cancellation: { reason: "x", by: "store" },
  },
  items: [{ id: "item_1", product_id: "prod_1", quantity: "2", offer: { id: "offer_1" } }],
};

test("el comprador ve qué puede hacer con su pedido, y nada del de otro", async () => {
  const own = request(ana, { order });
  await GET(own.req, own.res);
  assert.deepEqual(own.sent.order, {
    can_cancel: true,
    cancellation: null,
    delivery_note: "Tocar en el 2.º",
    lines: [
      { id: "item_1", product_id: "prod_1", variant_id: null, offer_id: "offer_1", quantity: 2 },
    ],
  });
  const paid = request(ana, { order, proofs: [{ id: "mpay_1" }] });
  await GET(paid.req, paid.res);
  assert.equal(paid.sent.order.can_cancel, false);
  const gone = request(ana, { order: { ...order, status: "canceled" } });
  await GET(gone.req, gone.res);
  assert.deepEqual(gone.sent.order.cancellation, { reason: "x", by: "store" });
  const other = request({ ...ana, actor_id: "cus_luis" }, { order });
  await assert.rejects(GET(other.req, other.res), /no encontrado/);
  const nobody = request(undefined, { order });
  await assert.rejects(GET(nobody.req, nobody.res), /Inicia sesión/);
});

test("cancelar exige la sesión del comprador y repetirlo no cambia nada", async () => {
  const own = request(ana, { body: { reason: "Me equivoqué de talla", customerId: "cus_x" } });
  await POST(own.req, own.res);
  assert.deepEqual(own.calls[0], [
    "order_1",
    { id: "cus_ana", customerId: "cus_ana", reason: "Me equivoqué de talla" },
  ]);
  assert.equal(own.sent.changed, true);
  await POST(own.req, own.res);
  assert.deepEqual({ ...own.sent }, { canceled: true, changed: false });
  for (const auth of [undefined, { actor_id: "mem_1", actor_type: "member" }]) {
    const { req, res, calls } = request(auth);
    await assert.rejects(POST(req, res), /Inicia sesión/);
    assert.equal(calls.length, 0);
  }
});
