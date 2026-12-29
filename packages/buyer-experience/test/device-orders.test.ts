import assert from "node:assert/strict";
import { test } from "node:test";
import { createDeviceOrders } from "../src/lib/device-orders.ts";

const memory = (initial?: string) => {
  let value: string | null = initial ?? null;
  return {
    getItem: async () => value,
    setItem: async (_key: string, next: string) => void (value = next),
  };
};
const order = (groupId: string, name: string | null = null) => ({
  groupId,
  at: "2026-12-29T00:00:00.000Z",
  email: null,
  total: 10,
  currency: "usd",
  stores: [{ id: "sel_1", name, number: 4, whatsapp: null, pickup: false }],
});

test("keeps the latest purchases once each, newest first", async () => {
  const orders = createDeviceOrders(memory());
  await orders.add(order("og_1"));
  await orders.add(order("og_2"));
  await orders.add(order("og_2", "Bodega"));
  assert.deepEqual(
    (await orders.list()).map((entry) => [entry.groupId, entry.stores[0].name]),
    [
      ["og_2", "Bodega"],
      ["og_1", null],
    ],
  );
  await orders.remove(["og_2"]);
  assert.deepEqual(
    (await orders.list()).map(({ groupId }) => groupId),
    ["og_1"],
  );
  for (let i = 0; i < 30; i += 1) await orders.add(order(`og_x${i}`));
  assert.equal((await orders.list()).length, 20);
});

test("damaged storage is the same as no purchases", async () => {
  assert.deepEqual(await createDeviceOrders(memory("{")).list(), []);
  assert.deepEqual(await createDeviceOrders(memory("[null, {}]")).list(), []);
});
