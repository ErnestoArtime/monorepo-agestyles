import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { asValue } from "@medusajs/framework/awilix";
import { createMedusaContainer, Modules } from "@medusajs/framework/utils";
import { AGESTYLES_INVENTORY_MOVEMENTS_MODULE } from "@agestyles/inventory-movements";
import { entryLocation, parseFirstEntry } from "../src/lib/first-stock-rules.ts";

const made = (globalThis.__made = []);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/store-warehouse"))
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const ensureStoreWarehouse=async()=>{globalThis.__made.push("warehouse");return{id:"new"}}',
      };
    if (/^\.\.?\//.test(specifier) && context.parentURL?.includes("/commerce-api/src/"))
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { recordFirstEntry } = await import("../src/lib/first-stock.ts");
hooks.deregister();

/** An item of the store without any level; `patch` replaces what the database answers. */
function fixture({ locations = ["l1"], fails = false, data = {} } = {}) {
  made.length = 0;
  const state = { levels: [], movements: [], keys: [] };
  const tables = {
    inventory_item_seller: [{ inventory_item_id: "i", seller_id: "shop" }],
    inventory_item: [
      { id: "i", sku: "AS-1", variants: [{ title: "S", product: { title: "Camiseta" } }] },
    ],
    stock_location_seller: locations.map((id) => ({ stock_location_id: id })),
    stock_location: [{ name: "Almacén" }],
    member: [{ email: "a@b.c" }],
    ...data,
  };
  const scope = createMedusaContainer();
  scope.register({
    query: asValue({ graph: async ({ entity }) => ({ data: tables[entity] ?? [] }) }),
    [Modules.LOCKING]: asValue({
      execute: async (keys, run) => {
        state.keys = keys;
        return run();
      },
    }),
    [Modules.INVENTORY]: asValue({
      listInventoryLevels: async () => state.levels,
      createInventoryLevels: async (rows) => {
        state.levels.push(...rows.map((row, n) => ({ ...row, id: `level${n}` })));
        return state.levels;
      },
      deleteInventoryLevels: async (ids) => {
        state.levels = state.levels.filter(({ id }) => !ids.includes(id));
      },
    }),
    [AGESTYLES_INVENTORY_MOVEMENTS_MODULE]: asValue({
      listInventoryMovements: async ({ request_id }) =>
        state.movements.filter((row) => row.request_id === request_id),
      createInventoryMovements: async (row) => {
        if (fails) throw new Error("history failed");
        state.movements.push({ ...row, id: "m" });
        return state.movements.at(-1);
      },
      deleteInventoryMovements: async () => {},
    }),
  });
  const run = (extra) =>
    recordFirstEntry(
      scope,
      { sellerId: "shop", memberId: "me" },
      {
        inventory_item_id: "i",
        variant_id: null,
        location_id: null,
        quantity: 4,
        request_id: "attempt-1",
        ...extra,
      },
      null,
    );
  return { state, run };
}

test("the first units make the level and its «alta» once", async () => {
  const { state, run } = fixture();
  const first = await run();
  assert.equal((await run()).id, first.id);
  assert.deepEqual(
    state.levels.map(({ location_id, stocked_quantity }) => [location_id, stocked_quantity]),
    [["l1", 4]],
  );
  assert.equal(state.movements.length, 1);
  assert.deepEqual(
    [first.type, first.quantity_before, first.quantity_after, first.title, first.actor_email],
    ["alta", 0, 4, "Camiseta · S", "a@b.c"],
  );
  assert.ok(state.keys.includes("agestyles-inventory:i:l1"));
  // The answer was lost and somebody wrote another number: it is not added.
  await assert.rejects(run({ quantity: 6, request_id: "attempt-2" }), /ya tiene existencias/);
  assert.equal(made.length, 0);
});

test("without its movement there is no stock either", async () => {
  const { state, run } = fixture({ fails: true });
  await assert.rejects(run(), { message: "history failed" });
  assert.deepEqual(state.levels, []);
});

test("the warehouse is the only one, the chosen one, or a new one", async () => {
  await assert.rejects(fixture({ locations: ["l1", "l2"] }).run(), /Elige el almacén/);
  const two = fixture({ locations: ["l1", "l2"] });
  await two.run({ location_id: "l2" });
  assert.equal(two.state.levels[0].location_id, "l2");
  await assert.rejects(fixture().run({ location_id: "other" }), /no es de tu tienda/);
  const none = fixture({ locations: [] });
  await none.run();
  assert.deepEqual([made, none.state.levels[0].location_id], [["warehouse"], "new"]);
  assert.equal(entryLocation([], null), null);
});

test("another store's piece is refused before anything is made", async () => {
  await assert.rejects(
    fixture({ locations: [], data: { inventory_item_seller: [] } }).run(),
    /tu tienda/,
  );
  assert.deepEqual(made, []);
});

test("nobody's number is guessed", () => {
  const body = { variant_id: "v", quantity: 3, request_id: "attempt-1" };
  assert.equal(parseFirstEntry(body).quantity, 3);
  for (const patch of [
    { quantity: undefined },
    { quantity: 0 },
    { quantity: 1.5 },
    { quantity: "3" },
    { quantity: 2_000_000 },
    { inventory_item_id: "i" },
    { variant_id: "" },
    { request_id: undefined },
  ])
    assert.throws(() => parseFirstEntry({ ...body, ...patch }));
});
