import assert from "node:assert/strict";
import { test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const { assertLineStoreOpen, assertOfferStoreOpen, assertStoresOpen, readClosure } =
  await import("../src/lib/store-closure.ts");

const closed = { closed: true, back_on: "2999-01-15", note: "Vacaciones" };
const tables = {
  seller: [
    { id: "sel_open", name: "Abierta", metadata: { agestyles_closure: { closed: false } } },
    {
      id: "sel_past",
      name: "Volvió",
      metadata: { agestyles_closure: { closed: true, back_on: "2020-01-01" } },
    },
    { id: "sel_closed", name: "Bodega", metadata: { agestyles_closure: closed } },
    { id: "sel_new", name: "Nueva", metadata: null },
  ],
  offer: [
    { id: "offer_open", seller_id: "sel_open" },
    { id: "offer_closed", seller_id: "sel_closed" },
  ],
  cart: [
    {
      id: "cart_1",
      items: [
        { id: "cali_open", offer: { seller_id: "sel_open" } },
        { id: "cali_closed", offer: { seller_id: "sel_closed" } },
      ],
    },
  ],
};
const scope = {
  resolve: (name) =>
    name === ContainerRegistrationKeys.QUERY
      ? {
          graph: async ({ entity, filters }) => ({
            data: tables[entity].filter(({ id }) => [filters.id].flat().includes(id)),
          }),
        }
      : name === Modules.LOCKING && { execute: (_key, run) => run() },
};
const refused = { type: "not_allowed", message: /Bodega está cerrada por ahora/ };

test("a closed store sells nothing; the others, and one already back, do", async () => {
  await assertStoresOpen(scope, ["sel_open", "sel_past", "sel_new", null, undefined]);
  await assertStoresOpen(scope, []);
  await assert.rejects(assertStoresOpen(scope, ["sel_open", "sel_closed"]), refused);
});

test("neither adding a product nor more units of one already in the cart", async () => {
  await assertOfferStoreOpen(scope, "offer_open");
  await assertOfferStoreOpen(scope, undefined);
  await assertOfferStoreOpen(scope, "offer_404");
  await assert.rejects(assertOfferStoreOpen(scope, "offer_closed"), refused);
  await assertLineStoreOpen(scope, "cart_1", "cali_open");
  await assert.rejects(assertLineStoreOpen(scope, "cart_1", "cali_closed"), refused);
});

test("the team reads the closing only while it is in force", async () => {
  assert.deepEqual(await readClosure(scope, "sel_closed"), {
    back_on: "2999-01-15",
    note: "Vacaciones",
  });
  assert.equal(await readClosure(scope, "sel_past"), null);
  await assert.rejects(readClosure(scope, "sel_404"), { type: "not_found" });
});
