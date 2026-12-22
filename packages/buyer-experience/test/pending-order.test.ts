import assert from "node:assert/strict";
import test from "node:test";
import { createPendingOrders, findPendingOrder } from "../src/lib/pending-order.ts";

function setup({ completed = true, error }: { completed?: boolean; error?: unknown } = {}) {
  const data = new Map<string, string>();
  const pending = createPendingOrders({
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    removeItem: async (key) => void data.delete(key),
  });
  const calls = { complete: 0 };
  const server = {
    isCompleted: async () => {
      if (error) throw error;
      return completed;
    },
    complete: async () => {
      calls.complete++;
      return { id: "og_1", orders: [{}, {}] };
    },
  };
  return { data, pending, server, calls };
}
const order = { cartId: "cart_1", customerId: "cus_1" };

test("al reabrir la app se recupera una sola vez el pedido que ya existía", async () => {
  const { pending, server } = setup();
  await pending.save(order);
  const found = await findPendingOrder(pending, "cus_1", server);
  assert.deepEqual(
    [found?.cartId, found?.group.id, found?.group.orders.length],
    ["cart_1", "og_1", 2],
  );
  assert.equal(await findPendingOrder(pending, "cus_1", server), null);
});

test("un carrito sin completar nunca se convierte en pedido por sí solo", async () => {
  const { pending, server, calls } = setup({ completed: false });
  await pending.save(order);
  assert.equal(await findPendingOrder(pending, "cus_1", server), null);
  assert.equal(calls.complete, 0);
  assert.deepEqual(await pending.read(), order, "el siguiente intento sabe que hubo uno dudoso");
});

test("el pedido de una cuenta no se muestra a otra ni a un invitado", async () => {
  const { pending, server, calls } = setup();
  await pending.save(order);
  for (const other of ["cus_2", null])
    assert.equal(await findPendingOrder(pending, other, server), null);
  assert.equal(calls.complete, 0);
  assert.ok(await findPendingOrder(pending, "cus_1", server));
});

test("sin conexión se conserva para después; un carrito inexistente se descarta", async () => {
  for (const [error, kept] of [
    [new TypeError("Network request failed"), true],
    [{ status: 503 }, true],
    [{ status: 404 }, false],
  ] as const) {
    const { pending, server } = setup({ error });
    await pending.save(order);
    assert.equal(await findPendingOrder(pending, "cus_1", server), null);
    assert.equal(Boolean(await pending.read()), kept);
  }
});

test("no interfiere mientras la pantalla de compra está confirmando", async () => {
  const { pending, server, calls } = setup();
  await pending.save(order);
  pending.setPlacing(true);
  assert.equal(await findPendingOrder(pending, "cus_1", server), null);
  assert.equal(calls.complete, 0);
  pending.setPlacing(false);
  assert.ok(await findPendingOrder(pending, "cus_1", server));
});

test("ignora datos dañados, un almacenamiento que falla y no borra una compra más nueva", async () => {
  const { data, pending } = setup();
  for (const raw of [
    "{",
    "null",
    "[]",
    '{"cartId":"../x","customerId":null}',
    '{"cartId":"cart_1"}',
  ]) {
    data.set("agestyles:pending-order", raw);
    assert.equal(await pending.read(), null);
  }
  await pending.save(order);
  await pending.forget("cart_0");
  assert.deepEqual(await pending.read(), order);
  const fail = async () => Promise.reject(new Error("disk full"));
  const broken = createPendingOrders({ getItem: fail, setItem: fail, removeItem: fail });
  await broken.save(order);
  await broken.forget("cart_1");
  assert.equal(await broken.read(), null);
});
