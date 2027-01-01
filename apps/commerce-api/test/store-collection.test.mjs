import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const events = [];
globalThis.__collectEvents = events;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./notifications")
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const AGESTYLES_EVENTS={PAYMENT_VERIFIED:"verified"};export const emitAgestylesEventSafely=async(_s,n,d)=>{globalThis.__collectEvents.push(d)}',
      };
    if (specifier === "./order-settlement")
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const currentSettlement=async(s)=>s.settlement??null;export const assertCupProof=async()=>{}",
      };
    return next(specifier === "./order-lock" ? "./order-lock.ts" : specifier, context);
  },
});
const { collectOrder } = await import("../src/lib/store-collection.ts");

function scopeWith({ order = {}, proofs = [], settlement, owner = "sel_1" } = {}) {
  const saved = {
    order: {
      id: "order_1",
      customer_id: "cus_1",
      currency_code: "usd",
      total: 43,
      status: "pending",
      ...order,
    },
    proofs,
  };
  const service = {
    listForOrder: async () => proofs,
    submitPayment: async (input) => {
      const proof = { id: "mpay_1", status: "pending", ...input };
      proofs.push(proof);
      return proof;
    },
    reviewPayment: async (id, by, { status }) => {
      const payment = Object.assign(
        proofs.find((p) => p.id === id),
        { status, reviewed_by: by },
      );
      return { payment, changed: true };
    },
  };
  const services = {
    query: {
      graph: async ({ entity }) => ({
        data: entity === "order_seller" ? [{ seller_id: owner }] : [],
      }),
    },
    agestylesManualPayments: service,
    order: { retrieveOrder: async () => saved.order },
    locking: { execute: (_key, run) => run() },
  };
  return { proofs, settlement, resolve: (name) => services[name] };
}
const input = { orderId: "order_1", sellerId: "sel_1", memberId: "mem_ana", method: "cash" };

test("the store records the whole order as paid, once, and who did it", async () => {
  events.length = 0;
  const scope = scopeWith();
  const first = await collectOrder(scope, input);
  const again = await collectOrder(scope, input);
  assert.deepEqual([first.changed, again.changed], [true, false]);
  assert.equal(scope.proofs.length, 1);
  const [{ amount, currency_code, status, reviewed_by }] = scope.proofs;
  assert.deepEqual(
    { amount, currency_code, status, reviewed_by },
    { amount: 43, currency_code: "usd", status: "verified", reviewed_by: "mem_ana" },
  );
  assert.equal(events.length, 1);
});

test("an order to be paid in CUP is recorded with its frozen amount", async () => {
  const scope = scopeWith({ settlement: { amount: 19350 } });
  await collectOrder(scope, input);
  assert.deepEqual([scope.proofs[0].amount, scope.proofs[0].currency_code], [19350, "cup"]);
});

test("the buyer's pending proof is confirmed only when it covers the order", async () => {
  const proof = (amount) => ({ id: "mpay_9", status: "pending", amount, currency_code: "usd" });
  const whole = scopeWith({ proofs: [proof(43)] });
  assert.equal((await collectOrder(whole, input)).payment.id, "mpay_9");
  await assert.rejects(collectOrder(scopeWith({ proofs: [proof(20)] }), input), /otro importe/);
});

test("another store's order and a canceled one are refused", async () => {
  await assert.rejects(collectOrder(scopeWith({ owner: "sel_2" }), input), /no encontrado/);
  await assert.rejects(
    collectOrder(scopeWith({ order: { status: "canceled" } }), input),
    /cancelado/,
  );
});

test("what the administration records does not say the store did it", async () => {
  const reference = async (memberId) =>
    (await collectOrder(scopeWith(), { ...input, memberId })).payment.reference;
  assert.equal(await reference("user_1"), "Cobro registrado por AgeStyles");
  assert.equal(await reference("mem_ana"), "Cobro registrado por la tienda");
});
