import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

// Exercise the route against in-memory services and inspect the compensated workflow input.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/vendor-commissions") || specifier.endsWith("/manual-catalog"))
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

function fixture({ owner = true, active = true, member = true, stock = 4, reserved = 1 } = {}) {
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
              product: { status: "draft", title: "Prenda" },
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
  const commissions = {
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
  return { req, res, writes, agent, offer };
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
