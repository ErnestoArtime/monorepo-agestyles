import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

// Exercise the route against in-memory services and inspect the compensated workflow input.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.endsWith("/product-sale-rules") ||
      specifier.endsWith("/product-ownership") ||
      specifier.endsWith("/store-customers") ||
      specifier.endsWith("/store-customers-rules") ||
      specifier.endsWith("/sale-title") ||
      specifier.endsWith("/vendor-commissions") ||
      specifier.endsWith("/manual-catalog")
    )
      return next(specifier + ".ts", context);
    if (specifier.endsWith("/record-agent-sale"))
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const recordAgentSaleWorkflow=scope=>scope.workflow",
      };
    return next(specifier, context);
  },
});
const { POST, GET } = await import("../src/api/vendor/agestyles/agent-sales/route.ts");
hooks.deregister();

function fixture({
  owner = true,
  active = true,
  member = true,
  stock = 4,
  reserved = 1,
  status = "draft",
} = {}) {
  const agent = { id: "sagent_a", seller_id: "shop", member_id: "member_a", code: "ANA1", active };
  const offer = {
    id: "offer",
    seller_id: "shop",
    product_id: "p",
    variant_id: "v",
    inventory_item_link: [
      {
        inventory_item_id: "item",
        required_quantity: 1,
        inventory_item: {
          location_levels: [
            { location_id: "loc", stocked_quantity: stock, reserved_quantity: reserved },
          ],
        },
      },
    ],
  };
  const services = {
    seller: {
      listSellerMembers: ({ member_id }) =>
        member_id === "me" || member ? [{ seller_id: "shop", member_id, is_owner: owner }] : [],
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph: ({ entity }) => ({
        data: {
          offer: [offer],
          stock_location_seller: [{ stock_location_id: "loc" }],
          product_change_action: [{ product_id: "p" }],
          product_variant: [
            {
              id: "draft1",
              product_id: "p",
              product: { status, title: "Prenda" },
              inventory_items: [
                {
                  inventory_item_id: "draftitem",
                  inventory: offer.inventory_item_link[0].inventory_item,
                },
              ],
            },
          ],
          inventory_item_seller: [{ inventory_item_id: "draftitem" }],
          stock_location: [{ name: "Central" }],
          inventory_item: [{ id: "item", title: "Camiseta" }],
        }[entity],
      }),
    },
    [Modules.LOCKING]: { execute: (_, run) => run() },
    [Modules.INVENTORY]: {
      listInventoryLevels: () => [{ stocked_quantity: stock, reserved_quantity: reserved }],
    },
  };
  const customers = [];
  services[ContainerRegistrationKeys.PG_CONNECTION] = {
    raw: (sql, bindings) => {
      if (sql.startsWith("insert")) customers.push(bindings);
      return { rows: [] };
    },
  };
  const commissions = {
    listAuthIdentities: () => [],
    listSalesAgents: (filters) =>
      [agent].filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value)),
    listCommissionRules: () => [{ id: "rule", product_id: null, kind: "percent", value: 10 }],
    listAgentSales: () => [],
  };
  const writes = [];
  const req = {
    query: {},
    seller_context: { seller_id: "shop" },
    auth_context: { actor_id: "me" },
    scope: {
      resolve: (key) => services[key] ?? commissions,
      workflow: {
        run: ({ input }) => {
          writes.push(input);
          return { result: { sale: input.sale } };
        },
      },
    },
    body: {
      location_id: "loc",
      payment_method: "cash",
      lines: [{ offer_id: "offer", quantity: 2, unit_price: 10 }],
    },
  };
  const res = {
    setHeader() {},
    status() {
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  return { req, res, writes, agent, offer, customers };
}

test("manager's own sale reduces stock without granting commission", async () => {
  const { req, res, writes } = fixture();
  await POST(req, res);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].stock[0].stocked_quantity, 2);
  assert.equal(writes[0].sale.agent_id, "member:me");
  assert.equal(res.body.commission, 0);
});
test("delegated sale credits the agent and keeps the real operator", async () => {
  const { req, res, writes, agent } = fixture();
  req.body.agent_id = agent.id;
  await POST(req, res);
  assert.equal(writes[0].entries[0].agent_id, agent.id);
  assert.equal(writes[0].movements[0].actor_id, "me");
  assert.equal(res.body.commission, 2);
});
test("reject unauthorized, foreign, inactive or removed agents and reserved stock before writing", async () => {
  for (const options of [
    { owner: false },
    { active: false },
    { member: false },
    { foreign: true },
    { reserved: 3 },
  ]) {
    const { req, res, writes, agent } = fixture(options);
    if (options.foreign) agent.seller_id = "elsewhere";
    req.body.agent_id = agent.id;
    await assert.rejects(POST(req, res));
    assert.deepEqual(writes, []);
  }
});
test("catalog excludes reservations by warehouse", async () => {
  const { req, res } = fixture();
  req.query.view = "catalog";
  await GET(req, res);
  assert.deepEqual(res.body.offers[0].available, { loc: 3 });
});

test("draft garment with stock and no offer is sold by variant without publishing it", async () => {
  const { req, res, writes } = fixture();
  req.query.view = "catalog";
  await GET(req, res);
  const draft = res.body.offers.find((row) => row.id === "draft:draft1");
  assert.equal(draft.price, null);
  assert.equal(draft.available.loc, 3);
  req.body.lines[0].offer_id = draft.id;
  await POST(req, res);
  assert.equal(writes[0].stock[0].inventory_item_id, "draftitem");
  assert.equal(writes[0].sale.lines[0].offer_id, null);
  assert.equal(writes[0].sale.lines[0].variant_id, "draft1");
});

test("published sizes without an offer remain sellable, rejected products do not", async () => {
  for (const status of ["published", "rejected"]) {
    const { req, res, writes } = fixture({ status });
    req.query.view = "catalog";
    await GET(req, res);
    assert.equal(
      res.body.offers.some((row) => row.id === "draft:draft1"),
      status === "published",
    );
    req.body.lines[0].offer_id = "draft:draft1";
    if (status === "published") {
      await POST(req, res);
      assert.equal(writes[0].stock[0].inventory_item_id, "draftitem");
    } else {
      await assert.rejects(POST(req, res));
      assert.deepEqual(writes, []);
    }
  }
});

test("a stale picker cannot sell the old inventory after the variant gets an offer", async () => {
  const { req, res, writes, offer } = fixture();
  req.query.view = "catalog";
  await GET(req, res);
  req.body.lines[0].offer_id = res.body.offers.find((row) => row.id === "draft:draft1").id;
  offer.variant_id = "draft1";
  await assert.rejects(POST(req, res), /not found|actualiza/i);
  assert.deepEqual(writes, []);
});

test("manual orders suggest the base price, never bulk or regional prices", async () => {
  const { req, res, offer } = fixture();
  req.query.view = "catalog";
  offer.prices = [
    { currency_code: "usd", amount: 5, min_quantity: 10 },
    { currency_code: "usd", amount: 7, price_rules: [{ attribute: "region_id", value: "reg" }] },
    { currency_code: "usd", amount: 10 },
  ];
  await GET(req, res);
  assert.equal(res.body.offers[0].price, 10);
  offer.prices.pop();
  await GET(req, res);
  assert.equal(res.body.offers[0].price, null);
});

test("history pagination never lets an agent read another agent's page", async () => {
  const { req, res, agent } = fixture({ owner: false });
  agent.member_id = "me";
  req.query = { agent_id: "other", limit: "20", offset: "100", source: "online" };
  const commissions = req.scope.resolve("commissions");
  commissions.listAndCountAgentSales = (filters, options) => {
    assert.deepEqual(filters, { seller_id: "shop", agent_id: agent.id, source: "online" });
    assert.deepEqual(options, { order: { created_at: "DESC", id: "DESC" }, take: 20, skip: 100 });
    return [[{ id: "s101" }], 101];
  };
  await GET(req, res);
  assert.deepEqual(res.body, { agent_sales: [{ id: "s101" }], count: 101, offset: 100, limit: 20 });
});

test("a new customer is written down with the sale and one deleted meanwhile does not stop it", async () => {
  const { req, res, writes, customers } = fixture();
  req.body.customer = { name: " Rosa  Díaz ", phone: "5123 4567" };
  await POST(req, res);
  assert.equal(writes[0].sale.buyer_key, "5351234567");
  assert.equal(customers[0].name, "Rosa Díaz");
  assert.equal(writes[0].sale.lines[0].location_id, "loc");
  req.body.customer = { key: "5359999999" };
  await POST(req, res);
  assert.equal(writes[1].sale.buyer_key, null);
  assert.equal(customers.length, 1);
  req.body.customer = { name: "Rosa", phone: "12" };
  await assert.rejects(POST(req, res), /teléfono/);
  assert.equal(writes.length, 2);
});

test("an agent without access to the orders does not get the buyers with the catalog", async () => {
  const { req, res, agent } = fixture({ owner: false });
  agent.member_id = "me";
  req.query.view = "catalog";
  req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw = () => ({
    rows: [{ buyer_key: "5351234567", name: "Rosa", orders: 1, spent: 1, found: 1 }],
  });
  await GET(req, res);
  assert.deepEqual(res.body.customers, []);
  Object.assign(req, { permissions_enforced: true, permissions: { orders: "view" } });
  await GET(req, res);
  assert.deepEqual(res.body.customers, [
    { key: "5351234567", name: "Rosa", phone: "+5351234567" },
  ]);
});

const HOUR = 3600_000;
test("a sale made without connection keeps its time and price in the sale and the stock history", async () => {
  const { req, res, writes } = fixture();
  const sold = new Date(Date.now() - 5 * HOUR);
  Object.assign(req.body, { request_id: "sin-red-0001", member_id: "me" });
  req.body.sold_at = sold.toISOString();
  req.body.lines[0].unit_price = 7.5;
  await POST(req, res);
  const [{ sale, movements }] = writes;
  assert.ok(Math.abs(Date.parse(sale.created_at) - sold.getTime()) < 1000);
  assert.equal(movements[0].created_at, sale.created_at);
  assert.match(movements[0].reason, /sin conexión/);
  assert.equal(sale.lines[0].unit_price, 7.5);
  assert.equal(sale.request_id, "sin-red-0001");
});

test("a kept sale is refused for another person, a wrong time or missing stock", async () => {
  for (const [change, message, options] of [
    [{ member_id: "somebody" }, /otra persona/],
    [{ sold_at: new Date(Date.now() + HOUR).toISOString() }, /posterior/],
    [{ sold_at: new Date(Date.now() - 8 * 24 * HOUR).toISOString() }, /7 días/],
    [
      { sold_at: new Date(Date.now() - HOUR).toISOString() },
      /No hay suficiente stock/,
      { stock: 1, reserved: 0 },
    ],
  ]) {
    const { req, res, writes } = fixture(options);
    Object.assign(req.body, change);
    await assert.rejects(POST(req, res), message);
    assert.deepEqual(writes, []);
  }
});

test("a repeated sale returns the recorded one even if its product or agent is gone", async () => {
  const { req, res, writes, offer } = fixture();
  offer.seller_id = "elsewhere";
  Object.assign(req.body, { request_id: "sin-red-0002", agent_id: "sagent_gone" });
  const commissions = req.scope.resolve("commissions");
  const recorded = { id: "asale_1", agent_id: "sagent_gone", lines: [{ commission: 2 }] };
  commissions.listAgentSales = (filters) => {
    assert.deepEqual(filters, { seller_id: "shop", request_id: "sin-red-0002" });
    return [recorded];
  };
  await POST(req, res);
  assert.deepEqual(res.body, { agent_sale: recorded, commission: 2 });
  assert.deepEqual(writes, []);
});

test("an agent cannot read somebody else's sale by repeating its attempt", async () => {
  const { req, res, writes, agent } = fixture({ owner: false });
  agent.member_id = "me";
  req.body.request_id = "sin-red-0003";
  req.scope.resolve("commissions").listAgentSales = () => [{ agent_id: "other", lines: [] }];
  await assert.rejects(POST(req, res), /Otra persona/);
  assert.deepEqual(writes, []);
});
