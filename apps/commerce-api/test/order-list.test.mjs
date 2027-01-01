import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

registerHooks({
  resolve(specifier, context, next) {
    return next(
      /\/(order-[a-z-]+|product-ownership|codifiers|codifier-rules)$/.test(specifier)
        ? specifier + ".ts"
        : specifier,
      context,
    );
  },
});
const { orderNumbers, ordersToCsv, parseOrderListQuery } =
  await import("../src/lib/order-list-rules.ts");
const { listOrders, pendingOrders } = await import("../src/lib/order-list.ts");
const { GET: exportRoute } = await import("../src/api/vendor/agestyles/orders/export/route.ts");
const { GET: listRoute } = await import("../src/api/vendor/agestyles/orders/route.ts");
const { UNAUTHORIZED, FORBIDDEN, INVALID_DATA } = MedusaError.Types;

test("the filters are validated and a search knows a number from a phone or a name", () => {
  const { q, number, digits } = parseOrderListQuery({ q: " #23 " });
  assert.deepEqual([q, number, digits], ["#23", 23, ""]);
  assert.equal(parseOrderListQuery({ q: "Yané" }).q, "yane");
  assert.equal(parseOrderListQuery({ q: "+53 5333-4444" }).digits, "5353334444");
  assert.deepEqual(parseOrderListQuery({ stage: "to_prepare" }).stages, ["pending", "preparing"]);
  assert.deepEqual(parseOrderListQuery({ stage: "ready" }).stages, ["ready"]);
  assert.deepEqual(parseOrderListQuery({ payment: "to_collect" }).payments, [
    "due",
    "review",
    "rejected",
  ]);
  for (const wrong of [
    { stage: "constructor" },
    { payment: "x" },
    { from: "2026-02-30" },
    { to: "ayer" },
    { from: "2026-12-10", to: "2026-12-01" },
  ])
    assert.throws(() => parseOrderListQuery(wrong), { type: INVALID_DATA });
});

test("the notice of a purchase names all its orders", () => {
  assert.equal(orderNumbers([{ display_id: 24 }, { display_id: 23 }]), "#23 y #24");
  assert.equal(
    orderNumbers([{ display_id: 23 }, { display_id: 24 }, { display_id: 25 }]),
    "#23, #24 y #25",
  );
  assert.equal(orderNumbers([{ display_id: 23 }, null]), "#23");
  assert.equal(orderNumbers(undefined), null);
});

const groups = [
  { stage: "pending", payment: "due", orders: 3, total: "30", currency: "usd" },
  { stage: "pending", payment: "paid", orders: 2, total: "20", currency: "usd" },
  { stage: "dispatched", payment: "review", orders: 1, total: "5.5", currency: "usd" },
  { stage: "delivered", payment: "due", orders: 1, total: "83", currency: "usd" },
  { stage: "canceled", payment: "none", orders: 4, total: "0", currency: "usd" },
];
function scopeWith(role = { is_owner: true }) {
  const asked = [];
  const services = {
    __pg_connection__: {
      raw: async (sql, values) => {
        asked.push(values);
        if (/group by stage, payment/.test(sql)) return { rows: groups };
        const exported = /string_agg/.test(sql);
        return {
          rows: [
            {
              id: "order_1",
              display_id: 1,
              name: "Yane",
              phone: "+5353334444",
              total: "30.00",
              stage: "pending",
              payment: "due",
              status: "pending",
              currency_code: "usd",
              created_at: "2026-12-29T02:30:00Z",
              ...(exported ? { items: "=2 × Guayabera (L); azul", cup: "80510" } : {}),
            },
          ],
        };
      },
    },
    query: { graph: async () => ({ data: [{ id: "order_1", items: [{ id: "line_1" }] }] }) },
    agestylesManualPayments: {
      listManualPayments: async () => [{ id: "p", order_id: "order_1", status: "rejected" }],
    },
    seller: {
      listSellerMembers: async ({ seller_id, member_id }) => [{ seller_id, member_id, ...role }],
    },
    auth: { listAuthIdentities: async () => [] },
  };
  return { asked, resolve: (name) => services[name] };
}

test("each filter counts all the orders the others leave, not those of the page", async () => {
  const scope = scopeWith();
  const page = await listOrders(scope, "sel_1", { stage: "to_prepare", payment: "to_collect" });
  assert.equal(page.count, 3);
  assert.deepEqual(page.stages, { pending: 3, dispatched: 1, delivered: 1 });
  assert.deepEqual(page.payments, { due: 3, paid: 2 });
  const [order] = page.orders;
  assert.deepEqual([order.buyer_name, order.total, order.proof], ["Yane", 30, "rejected"]);
  assert.equal(order.items[0].id, "line_1");
  assert(scope.asked.every(({ seller }) => seller === "sel_1"));
  // Every named value of the query is given, or knex would refuse it.
  assert(scope.asked.every((values) => Object.values(values).every((v) => v !== undefined)));
});

test("the administration reads the same list of every store, or of one (AG-254)", async () => {
  const { GET: adminList } = await import("../src/api/admin/agestyles/orders/route.ts");
  const { GET: adminExport } = await import("../src/api/admin/agestyles/orders/export/route.ts");
  const ask = async (route, query, actor_type = "user") => {
    const scope = scopeWith();
    const body = await new Promise((resolve, reject) =>
      route(
        { query, scope, auth_context: { actor_id: "user_1", actor_type } },
        { setHeader() {}, send: resolve, json: resolve },
      ).catch(reject),
    );
    return { body, asked: scope.asked };
  };
  const all = await ask(adminList, { q: "#23" });
  assert.equal(all.body.count, 11);
  assert(all.asked.every(({ seller, number, q }) => seller === "" && number === 23 && q === "23"));
  const one = await ask(adminList, { tienda: "sel_1" });
  assert(one.asked.every(({ seller }) => seller === "sel_1"));
  assert.match((await ask(adminExport, {})).body, /;Tienda;/);
  await assert.rejects(ask(adminList, { tienda: "x" }), { type: INVALID_DATA });
  await assert.rejects(ask(adminList, {}, "member"), { type: FORBIDDEN });
  await assert.rejects(ask(adminExport, {}, "customer"), { type: FORBIDDEN });
});

test("the summary keeps the delivered orders that nobody has paid", async () => {
  const summary = await pendingOrders(scopeWith(), "sel_1");
  assert.deepEqual(summary, {
    orders: 11,
    to_prepare: 5,
    to_deliver: 1,
    to_collect: 5,
    delivered_unpaid: 1,
    to_review: 1,
    amount: 118.5,
    currency_code: "usd",
  });
});

test("the export is in Havana time, safe for a spreadsheet and only for who runs the store", async () => {
  const request = (role, change = {}) => ({
    query: {},
    auth_context: { actor_id: "mem_1" },
    seller_context: { seller_id: "sel_1" },
    permissions_enforced: true,
    permissions: { orders: "view" },
    scope: scopeWith(role),
    ...change,
  });
  const run = (route, req) =>
    new Promise((resolve, reject) =>
      route(req, { setHeader() {}, send: resolve, json: resolve }).catch(reject),
    );
  const csv = await run(exportRoute, request());
  assert.match(csv, /^\uFEFFPedido;/);
  assert.match(
    csv,
    /2026-12-28 21:30;Yane;5353334444;"'=2 × Guayabera \(L\); azul";30\.00;USD;80510;/,
  );
  assert.equal(ordersToCsv([]).split("\r\n").length, 2);
  const support = { is_owner: false, role_id: "role_seller_support" };
  await assert.rejects(run(exportRoute, request(support)), { type: FORBIDDEN });
  assert.equal((await run(listRoute, request(support))).count, 11);
  for (const route of [listRoute, exportRoute]) {
    await assert.rejects(run(route, request(undefined, { permissions: {} })), { type: FORBIDDEN });
    await assert.rejects(run(route, request(undefined, { auth_context: undefined })), {
      type: UNAUTHORIZED,
    });
  }
});
