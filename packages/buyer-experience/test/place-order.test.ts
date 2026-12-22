import assert from "node:assert/strict";
import test from "node:test";
import { placeOrder, UnconfirmedOrderError } from "../src/lib/place-order.ts";

const noWait = async () => {};

/** A server that creates one order per cart and rejects a new payment session afterwards. */
function server({ lost = 0, refusal }: { lost?: number; refusal?: number } = {}) {
  const state = { orders: 0, payments: 0, completions: 0, lost };
  return {
    state,
    steps: {
      isCompleted: async () => state.orders > 0,
      pay: async () => {
        if (state.orders) throw Object.assign(new Error("authorized"), { status: 400 });
        state.payments++;
      },
      complete: async () => {
        state.completions++;
        if (refusal) throw Object.assign(new Error("refused"), { status: refusal });
        state.orders ||= 1;
        if (state.lost-- > 0) throw new TypeError("Network request failed");
        return { id: "group_1" };
      },
    },
  };
}

test("un pedido normal paga y completa una sola vez", async () => {
  const { steps, state } = server();
  assert.deepEqual(await placeOrder(steps, false, noWait), { id: "group_1" });
  assert.deepEqual([state.payments, state.completions, state.orders], [1, 1, 1]);
});

test("si se pierde la respuesta, recupera el mismo pedido sin volver a pagar", async () => {
  const { steps, state } = server({ lost: 2 });
  assert.deepEqual(await placeOrder(steps, false, noWait), { id: "group_1" });
  assert.deepEqual([state.payments, state.completions, state.orders], [1, 3, 1]);
});

test("tras un corte largo, el siguiente intento encuentra el pedido ya creado", async () => {
  const { steps, state } = server({ lost: 3 });
  await assert.rejects(placeOrder(steps, false, noWait), UnconfirmedOrderError);
  // Without reading the cart first, the new payment session is refused forever.
  await assert.rejects(placeOrder(steps, false, noWait), { status: 400 });
  assert.deepEqual(await placeOrder(steps, true, noWait), { id: "group_1" });
  assert.deepEqual([state.payments, state.orders], [1, 1]);
});

test("un rechazo del servidor no se repite; un conflicto o un 5xx sí", async () => {
  const refused = server({ refusal: 400 });
  await assert.rejects(placeOrder(refused.steps, false, noWait), { status: 400 });
  assert.equal(refused.state.completions, 1);
  for (const status of [409, 503]) {
    const unclear = server({ refusal: status });
    await assert.rejects(placeOrder(unclear.steps, false, noWait), UnconfirmedOrderError);
    assert.equal(unclear.state.completions, 3);
  }
});

test("sin pedido creado, el intento dudoso paga de nuevo; sin conexión sigue siendo dudoso", async () => {
  const { steps, state } = server();
  await placeOrder(steps, true, noWait);
  assert.equal(state.payments, 1);
  const offline = { ...steps, isCompleted: async () => Promise.reject(new TypeError("offline")) };
  await assert.rejects(placeOrder(offline, true, noWait), UnconfirmedOrderError);
});
