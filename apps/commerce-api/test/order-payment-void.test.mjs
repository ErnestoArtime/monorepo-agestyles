import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

const events = [];
globalThis.__voidEvents = events;
registerHooks({
  resolve(specifier, context, next) {
    if (/\/notifications$/.test(specifier) && specifier.startsWith("."))
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const AGESTYLES_EVENTS={PAYMENT_VOIDED:"voided"};export const emitAgestylesEventSafely=async(_s,n,d)=>{globalThis.__voidEvents.push(d)}',
      };
    if (/\/(order-[a-z-]+|product-ownership)$/.test(specifier))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { voidOrderPayment } = await import("../src/lib/order-payment-void.ts");
const { POST } = await import("../src/api/vendor/agestyles/orders/[id]/void-payment/route.ts");
const { UNAUTHORIZED, FORBIDDEN, NOT_FOUND, NOT_ALLOWED, INVALID_DATA } = MedusaError.Types;

function scopeWith({
  payments = [{ id: "mpay_1", status: "verified", reviewed_by: "mem_ana" }],
  owner = "sel_1",
  status = "pending",
  returns = [],
  role = { is_owner: true },
  identities = [],
} = {}) {
  let queue = Promise.resolve();
  const services = {
    query: {
      graph: async ({ entity }) => ({
        data: entity === "order_seller" ? [{ seller_id: owner }] : returns,
      }),
    },
    agestylesManualPayments: {
      listForOrder: async () => payments,
      voidPayment: async (id, by, reason) => ({
        payment: Object.assign(
          payments.find((p) => p.id === id),
          { status: "rejected", rejection_reason: reason, voided_by: by, voided_at: new Date() },
        ),
        changed: true,
      }),
    },
    order: { retrieveOrder: async () => ({ status }) },
    locking: { execute: (_key, run) => (queue = queue.then(run)) },
    seller: {
      listSellerMembers: async ({ seller_id, member_id }) => [{ seller_id, member_id, ...role }],
    },
    auth: { listAuthIdentities: async () => identities },
  };
  return { payments, resolve: (name) => services[name] };
}
const input = {
  orderId: "order_1",
  reason: "El cliente se arrepintió",
  actor: { id: "mem_ana", sellerId: "sel_1" },
};

test("voiding keeps the payment with who confirmed it and who undid it, and only once", async () => {
  events.length = 0;
  const scope = scopeWith();
  const both = await Promise.all([voidOrderPayment(scope, input), voidOrderPayment(scope, input)]);
  assert.deepEqual(
    both.map(({ changed }) => changed),
    [true, false],
  );
  const [payment] = scope.payments;
  assert.deepEqual(
    [payment.status, payment.reviewed_by, payment.voided_by, payment.rejection_reason],
    ["rejected", "mem_ana", "mem_ana", "El cliente se arrepintió"],
  );
  assert.deepEqual(events, [{ payment_id: "mpay_1", order_id: "order_1", by_store: true }]);
});

test("the administration voids any store's payment; another store, none", async () => {
  await voidOrderPayment(scopeWith(), { ...input, actor: { id: "user_1" } });
  await assert.rejects(voidOrderPayment(scopeWith({ owner: "sel_2" }), input), {
    type: NOT_FOUND,
  });
});

test("nothing to void, a canceled order, returned goods or no reason are refused", async () => {
  events.length = 0;
  for (const [type, options, change] of [
    [NOT_ALLOWED, { payments: [] }],
    [NOT_ALLOWED, { payments: [{ id: "mpay_1", status: "pending" }] }],
    [NOT_ALLOWED, { payments: [{ id: "mpay_1", status: "rejected" }] }],
    [NOT_ALLOWED, { status: "canceled" }],
    [NOT_ALLOWED, { returns: [{ id: "ret_1", status: "received" }] }],
    [NOT_FOUND, {}, { paymentId: "mpay_other" }],
    [INVALID_DATA, {}, { reason: undefined }],
    [INVALID_DATA, {}, { reason: "  " }],
    [INVALID_DATA, {}, { reason: "x".repeat(241) }],
  ])
    await assert.rejects(voidOrderPayment(scopeWith(options), { ...input, ...change }), { type });
  assert.deepEqual(events, []);
});

test("only who runs the store or the marketplace may ask for it", async () => {
  const call = (options, change = {}) => {
    const req = {
      params: { id: "order_1" },
      auth_context: { actor_id: "mem_ana" },
      seller_context: { seller_id: "sel_1" },
      permissions_enforced: true,
      permissions: { orders: "manage" },
      body: { reason: input.reason },
      scope: scopeWith(options),
      ...change,
    };
    return new Promise((resolve, reject) => POST(req, { json: resolve }).catch(reject));
  };
  assert.equal((await call()).changed, true);
  const clerk = { is_owner: false, role_id: "role_seller_order_management" };
  assert.equal(
    (await call({ role: { is_owner: false, role_id: "role_seller_administration" } })).changed,
    true,
  );
  const admin = { app_metadata: { member_id: "mem_ana", user_id: "user_1" } };
  assert.equal((await call({ role: clerk, identities: [admin] })).changed, true);
  await assert.rejects(call({ role: clerk }), { type: FORBIDDEN });
  await assert.rejects(call({}, { permissions: { orders: "none" } }), { type: FORBIDDEN });
  await assert.rejects(call({}, { permissions_enforced: false }), { type: FORBIDDEN });
  await assert.rejects(call({}, { auth_context: undefined }), { type: UNAUTHORIZED });
  await assert.rejects(call({}, { seller_context: undefined }), { type: UNAUTHORIZED });
});
