import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      /\/(vendor-commissions|analytics-period|product-ownership)$/.test(specifier)
        ? specifier + ".ts"
        : specifier,
      context,
    );
  },
});
const { GET: report } = await import("../src/api/vendor/agestyles/commissions/report/route.ts");
const { GET: download } = await import("../src/api/vendor/agestyles/agent-sales/export/route.ts");
hooks.deregister();

function fixture(owner = true, count = 0) {
  const calls = [];
  const service = {
    listSellerMembers: () => [{ seller_id: "shop", member_id: "me", is_owner: owner }],
    listSalesAgents: () => [],
    listAuthIdentities: () => [],
    listAgentSales: (filters, options) => {
      calls.push({ filters, options });
      return Array(Math.min(count, options.take)).fill({
        status: "paid",
        created_at: "2026-01-01",
        total: 1,
        lines: [],
      });
    },
  };
  const req = {
    query: { agent_id: "a", source: "manual", payment_method: "cash", to: "2026-03-01" },
    seller_context: { seller_id: "shop" },
    auth_context: { actor_id: "me" },
    scope: { resolve: () => service },
  };
  const res = {
    setHeader() {},
    json(body) {
      this.body = body;
    },
    send(body) {
      this.body = body;
    },
  };
  return { req, res, calls };
}

test("only managers can query or download store reports", async () => {
  for (const get of [report, download]) {
    const { req, res, calls } = fixture(false);
    await assert.rejects(get(req, res), { type: "forbidden" });
    assert.equal(calls.length, 0);
  }
});

test("report covers 30 complete days of La Habana and both endpoints respect store, agent and channel", async () => {
  for (const get of [report, download]) {
    const { req, res, calls } = fixture();
    await get(req, res);
    const { filters } = calls[0];
    assert.equal(filters.seller_id, "shop");
    assert.equal(filters.agent_id, "a");
    assert.equal(filters.payment_method, "cash");
    assert.equal(filters.source, "manual");
    if (get === report) {
      assert.equal(filters.status, "paid");
      assert.equal(res.body.from, "2026-01-31T05:00:00.000Z");
    } else assert.equal(filters.status, undefined);
  }
});

test("never deliver a partial CSV or flag a complete report at the limit", async () => {
  const csv = fixture(true, 5001);
  await assert.rejects(download(csv.req, csv.res), /periodo/);
  assert.equal(csv.res.body, undefined);
  for (const count of [10000, 10001]) {
    const { req, res } = fixture(true, count);
    await report(req, res);
    assert.equal(res.body.truncated, count > 10000);
    assert.equal(res.body.report.totals.count, 10000);
  }
});
