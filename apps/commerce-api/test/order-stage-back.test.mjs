import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

const events = [];
globalThis.__stageEvents = events;
const module = (code) => ({ shortCircuit: true, url: `data:text/javascript,${code}` });
registerHooks({
  resolve(specifier, context, next) {
    if (/\/notifications$/.test(specifier) && specifier.startsWith("."))
      return module(
        'export const AGESTYLES_EVENTS={ORDER_STAGE:"stage"};export const emitAgestylesEventSafely=async(_s,n,d)=>{globalThis.__stageEvents.push(d)}',
      );
    if (specifier.endsWith("/cancel-order-fulfillment"))
      return module("export const cancelOrderFulfillmentWorkflow=scope=>scope.undo");
    if (specifier.endsWith("/create-order-fulfillment"))
      return module("export const createOrderFulfillmentWorkflow=scope=>scope.create");
    if (specifier === "@medusajs/medusa/core-flows")
      return module(
        "export const updateFulfillmentWorkflow=scope=>scope.update;export const cancelOrderWorkflow=0;export const createOrderShipmentWorkflow=0;export const markOrderFulfillmentAsDeliveredWorkflow=0",
      );
    return next(
      /\/(order-[a-z-]+|product-ownership)$/.test(specifier) ? specifier + ".ts" : specifier,
      context,
    );
  },
});
const { POST } = await import("../src/api/vendor/agestyles/orders/[id]/fulfillments/route.ts");
const { UNAUTHORIZED, FORBIDDEN, NOT_FOUND, NOT_ALLOWED, INVALID_DATA } = MedusaError.Types;

function fixture(dates, { owner = "sel_1", admin = false, returns = [], status = "pending" } = {}) {
  const calls = [];
  const parcel = {
    id: "ful_1",
    location_id: "loc_1",
    items: [{ line_item_id: "line_1", inventory_item_id: "inv_1", quantity: 2 }],
    ...dates,
  };
  const other = {
    id: "ful_2",
    shipped_at: "x",
    items: [{ line_item_id: "line_1", inventory_item_id: "inv_1", quantity: 1 }],
  };
  const link = { inventory_item: { id: "inv_1", location_levels: [{ location_id: "loc_1" }] } };
  const order = {
    id: "order_1",
    status,
    version: 3,
    fulfillments: [parcel, other],
    items: [{ id: "line_1", offer: { seller_id: "sel_1", inventory_item_link: [link] } }],
  };
  const rows = {
    order_seller: [{ seller_id: owner }],
    order: [order],
    return: returns,
    stock_location_seller: [{ stock_location_id: "loc_1" }],
  };
  let queue = Promise.resolve();
  const services = {
    query: { graph: async ({ entity }) => ({ data: rows[entity] }) },
    locking: { execute: (_key, run) => (queue = queue.then(run)) },
    order: { updateOrderItem: async (selector, data) => calls.push([selector, data]) },
    auth: {
      listAuthIdentities: async () =>
        admin ? [{ app_metadata: { member_id: "mem_1", user_id: "user_1" } }] : [],
    },
  };
  const scope = {
    resolve: (name) => services[name],
    update: {
      run: async ({ input }) => {
        calls.push(input);
        Object.assign(parcel, input);
      },
    },
    undo: {
      run: async ({ input }) => {
        calls.push(input);
        parcel.canceled_at = "now";
      },
    },
  };
  const back = (from, change = {}) =>
    new Promise((resolve, reject) =>
      POST(
        {
          params: { id: "order_1" },
          auth_context: { actor_id: "mem_1" },
          seller_context: { seller_id: "sel_1" },
          permissions_enforced: true,
          permissions: { orders: "edit" },
          body: { action: "back", fulfillment_id: "ful_1", from },
          scope,
          ...change,
        },
        { json: resolve },
      ).catch(reject),
    );
  return { back, calls, parcel };
}

test("each stage goes back one step, once, and sent units can be sent again", async () => {
  events.length = 0;
  const { back, calls, parcel } = fixture({ packed_at: "x", shipped_at: "x" });
  const twice = await Promise.all([back("dispatched"), back("dispatched")]);
  assert.deepEqual(
    twice.map(({ stage, changed }) => [stage, changed]),
    [
      ["ready", true],
      ["ready", false],
    ],
  );
  // The other parcel already carries one unit of that line.
  assert.deepEqual(calls, [
    [{ order_id: "order_1", version: 3, item_id: "line_1" }, { shipped_quantity: 1 }],
    { id: "ful_1", shipped_at: null },
  ]);
  assert.equal((await back("ready")).stage, "preparing");
  assert.equal(parcel.packed_at, null);
  assert.equal((await back("preparing")).stage, "pending");
  assert.deepEqual(calls.at(-1), { order_id: "order_1", fulfillment_id: "ful_1" });
  assert.deepEqual(
    events.map(({ action, to }) => [action, to]),
    [
      ["back", "ready"],
      ["back", "preparing"],
      ["back", "pending"],
    ],
  );
});

test("a delivered order is only corrected by the administration, and not with a return", async () => {
  const delivered = { packed_at: "x", shipped_at: "x", delivered_at: "x" };
  await assert.rejects(fixture(delivered).back("delivered"), { type: FORBIDDEN });
  const allowed = fixture(delivered, { admin: true });
  assert.equal((await allowed.back("delivered")).stage, "dispatched");
  await assert.rejects(
    fixture(delivered, { admin: true, returns: [{ status: "requested" }] }).back("delivered"),
    { type: NOT_ALLOWED },
  );
});

test("refused: another store, another stage, canceled, without right or session", async () => {
  events.length = 0;
  const packed = { packed_at: "x" };
  for (const [type, options, from, change] of [
    [NOT_FOUND, { owner: "sel_2" }, "ready"],
    [NOT_FOUND, {}, "ready", { body: { action: "back", fulfillment_id: "ful_9", from: "ready" } }],
    [NOT_ALLOWED, {}, "preparing"],
    [NOT_ALLOWED, { status: "canceled" }, "ready"],
    [INVALID_DATA, {}, "pending"],
    [INVALID_DATA, {}, undefined],
    [FORBIDDEN, {}, "ready", { permissions: { orders: "view" } }],
    [UNAUTHORIZED, {}, "ready", { auth_context: undefined }],
    [UNAUTHORIZED, {}, "ready", { seller_context: undefined }],
  ]) {
    const { back, calls } = fixture(packed, options);
    await assert.rejects(back(from, change), { type });
    assert.deepEqual(calls, []);
  }
  assert.deepEqual(events, []);
});
