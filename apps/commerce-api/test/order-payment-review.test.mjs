import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

const events = [];
globalThis.__reviewEvents = events;
registerHooks({
  resolve(specifier, context, next) {
    if (/\/notifications$/.test(specifier) && specifier.startsWith("."))
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const AGESTYLES_EVENTS={PAYMENT_REJECTED:"rejected"};export const emitAgestylesEventSafely=async(_s,n,d)=>{globalThis.__reviewEvents.push(d)}',
      };
    return next(
      /\/(order-[a-z-]+|product-ownership)$/.test(specifier) ? specifier + ".ts" : specifier,
      context,
    );
  },
});
const base = "../src/api/vendor/agestyles/order-payments/[id]";
const { POST: reject } = await import(`${base}/reject/route.ts`);
const { GET: receipt } = await import(`${base}/receipt/route.ts`);
const { orderPaymentStates, withCollectorNames } =
  await import("../src/lib/order-payment-states.ts");
const { UNAUTHORIZED, FORBIDDEN, NOT_FOUND, NOT_ALLOWED, INVALID_DATA } = MedusaError.Types;

function call(route, { status = "pending", owner = "sel_1", image = "abc", ...change } = {}) {
  const payment = { id: "mpay_1", order_id: "order_1", status };
  let queue = Promise.resolve();
  const services = {
    query: { graph: async () => ({ data: [{ seller_id: owner }] }) },
    locking: { execute: (_key, run) => (queue = queue.then(run)) },
    agestylesManualPayments: {
      retrievePayment: async (id) => {
        if (id !== payment.id) throw new Error("not found");
        return payment;
      },
      retrieveReceiptImage: async () => image,
      reviewPayment: async (_id, by, decision) => {
        if (payment.status === decision.status) return { payment, changed: false };
        if (payment.status !== "pending")
          throw new MedusaError(NOT_ALLOWED, "El comprobante ya tiene otra decisión.");
        Object.assign(payment, { status: decision.status, reviewed_by: by });
        return { payment, changed: true };
      },
    },
  };
  const req = {
    params: { id: "mpay_1" },
    auth_context: { actor_id: "mem_1" },
    seller_context: { seller_id: "sel_1" },
    permissions_enforced: true,
    permissions: { orders: "edit" },
    body: { reason: "No ha llegado a la cuenta" },
    scope: { resolve: (name) => services[name] },
    ...change,
  };
  const headers = {};
  const ask = () =>
    new Promise((resolve, fail) =>
      route(req, { setHeader: (k, v) => (headers[k] = v), json: resolve }).catch(fail),
    );
  return Object.assign(ask, { payment, headers });
}

test("the store rejects a proof with a reason, once", async () => {
  events.length = 0;
  const ask = call(reject);
  const answers = await Promise.all([ask(), ask()]);
  assert.deepEqual(
    answers.map(({ changed }) => changed),
    [true, false],
  );
  assert.equal(ask.payment.reviewed_by, "mem_1");
  assert.deepEqual(events, [{ payment_id: "mpay_1", order_id: "order_1", by_store: true }]);
});

test("another store's proof, a role that only looks, no reason or one already decided", async () => {
  events.length = 0;
  for (const [type, change] of [
    [NOT_FOUND, { owner: "sel_2" }],
    [NOT_FOUND, { params: { id: "mpay_9" } }],
    [FORBIDDEN, { permissions: { orders: "view" } }],
    [UNAUTHORIZED, { auth_context: undefined }],
    [INVALID_DATA, { body: {} }],
    [INVALID_DATA, { body: { reason: "a" } }],
    [NOT_ALLOWED, { status: "verified" }],
  ])
    await assert.rejects(call(reject, change)(), { type });
  assert.deepEqual(events, []);
});

test("the photo is only for the store of the order and is not kept anywhere", async () => {
  const ask = call(receipt, { permissions: { orders: "view" } });
  assert.deepEqual(await ask(), { image_base64: "abc" });
  assert.equal(ask.headers["Cache-Control"], "private, no-store");
  await assert.rejects(call(receipt, { owner: "sel_2" })(), { type: NOT_FOUND });
  await assert.rejects(call(receipt, { image: null })(), { type: NOT_FOUND });
  await assert.rejects(call(receipt, { permissions: {} })(), { type: FORBIDDEN });
});

test("the store reads the whole proof and who rejected or voided it", async () => {
  const proof = {
    id: "mpay_1",
    order_id: "order_1",
    amount: "80510",
    currency_code: "cup",
    method: "transfer",
    reference: "TRX-9",
    reviewed_by: "user_1",
    reviewed_at: "2026-12-29",
    rejection_reason: "No llegó",
    status: "rejected",
  };
  const service = (rows) => ({ listManualPayments: async () => rows });
  const names = { graph: async () => ({ data: [{ id: "mem_1", first_name: "Ana" }] }) };
  const [admin] = await withCollectorNames(
    names,
    await orderPaymentStates(service([proof]), ["order_1"], "sel_1"),
  );
  assert.equal(admin.payment.reference, "TRX-9");
  assert.equal(admin.payment.amount, 80510);
  assert.deepEqual(admin.rejected, {
    by: "La administración de AgeStyles",
    reason: "No llegó",
    at: "2026-12-29",
  });
  const [voided] = await withCollectorNames(
    names,
    await orderPaymentStates(service([{ ...proof, voided_by: "mem_1", voided_at: "2026-12-30" }]), [
      "order_1",
    ]),
  );
  assert.deepEqual(voided.voided, { by: "Ana", reason: "No llegó", at: "2026-12-30" });
  assert.equal(voided.rejected, undefined);
});
