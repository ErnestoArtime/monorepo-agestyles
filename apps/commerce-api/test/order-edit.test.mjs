import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

const events = [];
globalThis.__editEvents = events;
const module = (code) => ({ shortCircuit: true, url: `data:text/javascript,${code}` });
const flows = [
  "beginOrderEditOrderWorkflow",
  "cancelBeginOrderEditWorkflow",
  "deleteReservationsByLineItemsWorkflow",
  "orderEditUpdateItemQuantityWorkflow",
  "updateOrderWorkflow",
  "updateReservationsWorkflow",
  "cancelOrderWorkflow",
];
registerHooks({
  resolve(specifier, context, next) {
    if (/\/notifications$/.test(specifier) && specifier.startsWith("."))
      return module(
        'export const AGESTYLES_EVENTS={ORDER_CHANGED:"changed"};export const emitAgestylesEventSafely=async(_s,n,d)=>{globalThis.__editEvents.push(d)}',
      );
    if (specifier === "./agent-online-sales")
      return module("export const refreshOnlineAgentSale=async s=>{s.calls.push(['agent'])}");
    if (specifier === "./order-settlement")
      return module(
        "export const currentSettlement=async s=>s.settlement??null;export const orderWithMetadata=async()=>({total:30});export const chooseSettlement=async(s,...a)=>{s.calls.push(['settle',...a])}",
      );
    if (specifier.endsWith("/cancel-order-fulfillment"))
      return module("export const cancelOrderFulfillmentWorkflow=0");
    if (specifier === "@medusajs/medusa/core-flows")
      return module(flows.map((f) => `export const ${f}=s=>s.flow('${f}')`).join(";"));
    return next(
      /\/(order-[a-z-]+|product-ownership|store-customers-rules)$/.test(specifier)
        ? specifier + ".ts"
        : specifier,
      context,
    );
  },
});
const { correctContact, reduceOrder, saveOrderNote } = await import("../src/lib/order-edit.ts");
const { reductionSummary, parseReduction } = await import("../src/lib/order-edit-rules.ts");
const { POST: itemsRoute } = await import("../src/api/vendor/agestyles/orders/[id]/items/route.ts");
const { NOT_FOUND, NOT_ALLOWED, INVALID_DATA, FORBIDDEN, UNAUTHORIZED } = MedusaError.Types;
const actor = { sellerId: "sel_1", memberId: "mem_1" };

function fixture(change = {}, { owner = "sel_1", proofs = [], open = [], settlement } = {}) {
  const calls = [];
  const offer = {
    inventory_item_link: [{ required_quantity: 1, inventory_item: { id: "inv_1" } }],
  };
  const order = {
    id: "order_1",
    status: "pending",
    items: [
      { id: "line_1", title: "Guayabera", variant_title: "L", quantity: 3, offer },
      { id: "line_2", title: "Gorra", variant_title: "Default", quantity: 1, offer },
    ],
    fulfillments: [],
    shipping_methods: [{ name: "Entrega a domicilio" }],
    shipping_address: {
      first_name: "Yane",
      last_name: "Pérez",
      phone: "53334444",
      address_1: "Calle 1",
      address_2: "",
      city: "Playa",
      metadata: { location: { lat: 23 }, other: 1 },
    },
    ...change,
  };
  const reservations = [
    { id: "res_1", line_item_id: "line_1", inventory_item_id: "inv_1", quantity: 3 },
    { id: "res_2", line_item_id: "line_2", inventory_item_id: "inv_1", quantity: 1 },
  ];
  const rows = { order_seller: [{ seller_id: owner }], order: [order], order_change: open };
  let queue = Promise.resolve();
  const services = {
    query: { graph: async ({ entity }) => ({ data: rows[entity] }) },
    locking: { execute: (_key, run) => (queue = queue.then(run)) },
    agestylesManualPayments: { listManualPayments: async () => proofs },
    inventory: {
      listReservationItems: async ({ line_item_id: ids }) =>
        reservations.filter((r) => ids.includes(r.line_item_id)),
    },
    event_bus: { emit: async ({ name }) => calls.push(["event", name]) },
    order: {
      confirmOrderChange: async (input) => {
        calls.push(["confirm", input]);
        for (const { id, quantity } of calls.find(
          ([name]) => name === "orderEditUpdateItemQuantityWorkflow",
        )[1].items) {
          if (quantity) order.items.find((line) => line.id === id).quantity = quantity;
          else order.items = order.items.filter((line) => line.id !== id);
        }
      },
      updateOrders: async (_id, data) => calls.push(["order", data]),
    },
    __pg_connection__: {
      raw: async (sql, values) => {
        calls.push(["sql", values]);
        return { rows: /order_item/.test(sql) ? [{ item_id: "line_2" }] : [] };
      },
    },
  };
  return {
    calls,
    order,
    settlement,
    resolve: (name) => services[name],
    flow: (name) => ({
      run: async ({ input }) => {
        calls.push([name, input]);
        return { result: { id: "ordch_1" } };
      },
    }),
  };
}
const names = ({ calls }) => calls.map(([name]) => name);

test("units leave the order and only their reservations are freed", async () => {
  events.length = 0;
  const scope = fixture();
  const body = {
    items: [
      { id: "line_1", quantity: 2 },
      { id: "line_2", quantity: 0 },
    ],
  };
  assert.equal(await reduceOrder(scope, actor, "order_1", body), true);
  assert.deepEqual(names(scope), [
    "beginOrderEditOrderWorkflow",
    "orderEditUpdateItemQuantityWorkflow",
    "confirm",
    "event",
    "deleteReservationsByLineItemsWorkflow",
    "updateReservationsWorkflow",
    "agent",
  ]);
  assert.deepEqual(scope.calls[4][1], { ids: ["line_2"] });
  assert.deepEqual(scope.calls[5][1], { updates: [{ id: "res_1", quantity: 2 }] });
  assert.equal(events[0].summary, "Ha quitado 1 × Guayabera (L), 1 × Gorra.");
  // The same request again: nothing else leaves, and the buyer is not told twice.
  assert.equal(await reduceOrder(scope, actor, "order_1", body), false);
  assert.equal(names(scope).filter((name) => name === "confirm").length, 1);
  assert.equal(events.length, 1);
});

test("a line of another order is never touched", async () => {
  const scope = fixture();
  await reduceOrder(scope, actor, "order_1", { items: [{ id: "line_foreign", quantity: 0 }] });
  assert.deepEqual(names(scope), ["sql", "agent"]);
});

test("an edit left open by a failure is closed first, and the CUP amount is fixed again", async () => {
  const scope = fixture({}, { open: [{ id: "x", change_type: "edit" }], settlement: { usd: 40 } });
  await reduceOrder(scope, actor, "order_1", { items: [{ id: "line_1", quantity: 1 }] });
  assert.equal(names(scope)[0], "cancelBeginOrderEditWorkflow");
  assert.deepEqual(
    scope.calls.filter(([name]) => name === "order" || name === "settle"),
    [
      ["order", { metadata: { agestyles_settlement: "" } }],
      ["settle", "order_1", "sel_1", "cup", false],
    ],
  );
});

test("nothing is changed in an order that is paid, being prepared, closed or foreign", async () => {
  events.length = 0;
  const one = { items: [{ id: "line_1", quantity: 1 }] };
  const line = { id: "line_1", quantity: 3, adjustments: [{ id: "adj" }] };
  for (const [type, change, options, body = one] of [
    [NOT_ALLOWED, {}, { proofs: [{ id: "p" }] }],
    [NOT_ALLOWED, { fulfillments: [{ id: "f" }] }],
    [NOT_ALLOWED, { status: "canceled" }],
    [NOT_ALLOWED, { metadata: { pos_payment_method: "cash" } }],
    [NOT_ALLOWED, { items: [line] }],
    [NOT_ALLOWED, {}, { open: [{ id: "x", change_type: "return" }] }],
    [NOT_ALLOWED, { payment_collections: [{ id: "pc", status: "completed" }] }],
    [NOT_FOUND, {}, { owner: "sel_2" }],
    [INVALID_DATA, {}, {}, { items: [{ id: "line_1", quantity: 4 }] }],
    [INVALID_DATA, {}, {}, { items: [{ id: "line_1", quantity: 1.5 }] }],
    [INVALID_DATA, {}, {}, { items: [{ id: "line_1", quantity: -1 }] }],
    [INVALID_DATA, {}, {}, { items: [{ id: "other", quantity: 1 }] }],
    [INVALID_DATA, {}, {}, { items: [] }],
    [INVALID_DATA, {}, {}, null],
    [
      INVALID_DATA,
      {},
      {},
      {
        items: [
          { id: "line_1", quantity: 0 },
          { id: "line_2", quantity: 0 },
        ],
      },
    ],
  ]) {
    const scope = fixture(change, options);
    await assert.rejects(reduceOrder(scope, actor, "order_1", body), { type });
    assert.deepEqual(scope.calls, []);
  }
  assert.deepEqual(events, []);
});

test("the address is corrected until the delivery, without the old point of the map", async () => {
  events.length = 0;
  const body = {
    first_name: "Yane",
    last_name: "Pérez",
    phone: "5333 4445",
    address_1: "Calle 2",
    city: "Playa",
  };
  const scope = fixture();
  assert.equal(await correctContact(scope, actor, "order_1", body), true);
  const { shipping_address: saved, user_id: by } = scope.calls[0][1];
  assert.equal(by, "mem_1");
  assert.deepEqual([saved.address_1, saved.metadata], ["Calle 2", { other: 1 }]);
  const phone = fixture();
  await correctContact(phone, actor, "order_1", { ...body, address_1: "Calle 1" });
  assert.deepEqual(phone.calls[0][1].shipping_address.metadata.location, { lat: 23 });
  const same = fixture();
  assert.equal(
    await correctContact(same, actor, "order_1", {
      ...body,
      address_1: "Calle 1",
      phone: "53334444",
    }),
    false,
  );
  assert.deepEqual(same.calls, []);
  assert.equal(events.length, 2);
  for (const [type, change, options, input = body] of [
    [NOT_FOUND, {}, { owner: "sel_2" }],
    [NOT_ALLOWED, { status: "canceled" }],
    [NOT_ALLOWED, { fulfillments: [{ delivered_at: "x" }] }],
    [INVALID_DATA, {}, {}, { ...body, phone: "123" }],
    [INVALID_DATA, {}, {}, { ...body, address_1: "" }],
    [INVALID_DATA, {}, {}, { ...body, first_name: "x".repeat(81) }],
  ])
    await assert.rejects(correctContact(fixture(change, options), actor, "order_1", input), {
      type,
    });
  const pickup = fixture({ shipping_methods: [{ name: "Recogida en tienda" }] });
  await correctContact(pickup, actor, "order_1", { first_name: "Leo", phone: "53334444" });
  assert.equal("address_1" in pickup.calls[0][1].shipping_address, false);
});

test("the note belongs to the store of the order", async () => {
  await assert.rejects(
    saveOrderNote(fixture({}, { owner: "sel_2" }), actor, "order_1", { note: "x" }),
    { type: NOT_FOUND },
  );
  await assert.rejects(saveOrderNote(fixture(), actor, "order_1", { note: "x".repeat(1001) }), {
    type: INVALID_DATA,
  });
  const scope = fixture();
  await saveOrderNote(scope, actor, "order_1", { note: " Llamar antes " });
  assert.equal(scope.calls[0][1].note, "Llamar antes");
});

test("changing an order needs a session and the right to edit it", async () => {
  const call = (change) =>
    new Promise((resolve, reject) =>
      itemsRoute(
        {
          params: { id: "order_1" },
          auth_context: { actor_id: "mem_1" },
          seller_context: { seller_id: "sel_1" },
          permissions_enforced: true,
          permissions: { orders: "edit" },
          body: { items: [{ id: "line_1", quantity: 1 }] },
          scope: fixture(),
          ...change,
        },
        { json: resolve },
      ).catch(reject),
    );
  assert.equal((await call()).changed, true);
  await assert.rejects(call({ permissions: { orders: "view" } }), { type: FORBIDDEN });
  await assert.rejects(call({ auth_context: undefined }), { type: UNAUTHORIZED });
  await assert.rejects(call({ seller_context: undefined }), { type: UNAUTHORIZED });
});

test("a long change is summed up", () => {
  const lines = Array.from({ length: 7 }, (_, i) => ({ id: `l${i}`, title: `T${i}`, quantity: 2 }));
  const asked = { items: lines.map(({ id }) => ({ id, quantity: 1 })) };
  assert.match(reductionSummary(parseReduction(asked, lines)), /1 × T4 y otros\.$/);
});
