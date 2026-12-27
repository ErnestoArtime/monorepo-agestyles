import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./analytics" ? "./analytics.ts" : specifier, context),
});
const { buildPlatformOverview } = await import("../src/lib/platform-overview.ts");

const now = new Date("2026-11-27T12:00:00Z");
const day = 86_400_000;
const order = (seller_id, ago, price, status = "pending") => ({
  seller_id,
  status,
  currency_code: "usd",
  created_at: new Date(now.getTime() - ago * day).toISOString(),
  items: [{ quantity: 2, unit_price: price }],
});

test("totals the period against the previous one and ranks stores", () => {
  const overview = buildPlatformOverview({
    orders: [
      order("a", 1, 10),
      order("a", 5, 5),
      order("b", 2, 30),
      order("b", 40, 100), // período anterior (30 días)
      order("a", 3, 999, "canceled"), // no cuenta
    ],
    sellers: [
      { id: "a", name: "Ana", status: "approved" },
      { id: "b", name: "Beto", status: "approved" },
      { id: "c", name: "Carla", status: "approved" },
      { id: "d", name: "Dani", status: "suspended" },
    ],
    productsByStatus: { published: 3 },
    pendingPayments: 2,
    now,
    days: 30,
  });
  assert.equal(overview.orders.current, 3);
  assert.equal(overview.orders.previous, 1);
  assert.deepEqual(overview.revenue.current, { USD: 90 });
  assert.deepEqual(overview.revenue.previous, { USD: 200 });
  assert.equal(overview.top_stores[0].name, "Beto");
  assert.equal(overview.stores_without_sales, 1); // solo Carla: Dani está suspendida
  assert.deepEqual(overview.stores.by_status, { approved: 3, suspended: 1 });
  assert.equal(overview.pending_payments, 2);
});
