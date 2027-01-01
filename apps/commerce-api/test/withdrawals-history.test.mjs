import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(
      /\/(vendor-commissions|notifications|vendor-inventory-movements|movement-skus|agent-payments|product-ownership)$/.test(
        name,
      ) && name.startsWith(".")
        ? name + ".ts"
        : name,
      context,
    );
  },
});
const { GET: balance } = await import("../src/api/vendor/agestyles/commissions/balance/route.ts");
const { GET: withdrawals } =
  await import("../src/api/vendor/agestyles/commission-withdrawals/route.ts");
const { GET: csv } =
  await import("../src/api/vendor/agestyles/inventory-movements/export/route.ts");
hooks.deregister();

function fixture(owner = true) {
  const rows = Array.from({ length: 105 }, (_, i) => ({
    id: "w" + i,
    agent_id: "me",
    seller_id: "shop",
    status: "requested",
    amount: 0.1,
  }));
  rows.unshift(
    ...Array.from({ length: 100 }, (_, i) => ({
      id: "old" + i,
      agent_id: "other",
      seller_id: "shop",
      status: "paid",
      amount: 1,
    })),
  );
  const matches = (filters) =>
    rows.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
  const service = {
    listSellerMembers: () => [{ seller_id: "shop", member_id: "member", is_owner: owner }],
    listSalesAgents: () => [{ id: "me", seller_id: "shop", member_id: "member" }],
    listCommissionEntries: () => [{ kind: "earned", amount: 25 }],
    listCommissionRules: () => [],
    listAuthIdentities: () => [],
    listAgentSales: () => [],
    listCommissionWithdrawals: (filters) => matches(filters),
    listAndCountCommissionWithdrawals: (filters, { take, skip }) => {
      const found = matches(filters);
      return [found.slice(skip, skip + take), found.length];
    },
  };
  const req = {
    query: {},
    seller_context: { seller_id: "shop" },
    auth_context: { actor_id: "member" },
    scope: { resolve: () => service },
  };
  const res = {
    json(body) {
      this.body = body;
    },
    setHeader() {},
    send(body) {
      this.body = body;
    },
  };
  return { req, res, service };
}

test("a manager who is also an agent sees their balance including every pending request", async () => {
  const { req, res, service } = fixture();
  await balance(req, res);
  assert.equal(res.body.agent_id, "me");
  assert.equal(res.body.requested, 10.5);
  assert.equal(res.body.available, 14.5);
  service.listSalesAgents = () => [];
  await assert.rejects(balance(req, res), /Indica el gestor/);
});

test("older pending requests remain reachable and an agent cannot change the scope", async () => {
  for (const owner of [true, false]) {
    const { req, res } = fixture(owner);
    req.query = {
      status: "requested",
      limit: "100",
      offset: "100",
      ...(!owner ? { agent_id: "other" } : {}),
    };
    await withdrawals(req, res);
    assert.equal(res.body.count, 105);
    assert.equal(res.body.commission_withdrawals.length, 5);
    assert.equal(res.body.commission_withdrawals[0].id, "w100");
  }
});

test("movement exports enforce permissions, filters and the size limit", async () => {
  const { req, res, service } = fixture();
  await assert.rejects(csv(req, res), { type: "forbidden" });
  req.permissions_enforced = true;
  req.permissions = { inventory_items: "view" };
  req.query = { type: "venta", actor_id: "actor", inventory_item_id: "item" };
  service.listInventoryMovements = (filters, { take }) => {
    assert.deepEqual(filters, { seller_id: "shop", ...req.query });
    return Array(take).fill({ created_at: new Date(), type: "venta" });
  };
  await assert.rejects(csv(req, res), /5.000/);
  assert.equal(res.body, undefined);
});
