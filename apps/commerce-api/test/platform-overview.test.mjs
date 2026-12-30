import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { parsePeriod } = await import("../src/lib/admin-period-rules.ts");
const { buildPlatformOverview } = await import("../src/lib/platform-overview.ts");

const now = new Date("2026-11-28T03:00:00Z"); // 27 nov, 22:00 en La Habana
const order = (seller_id, day, total, orders = 1) => ({
  seller_id,
  day,
  total,
  orders,
  currency_code: "usd",
});

test("totals the period against the previous one and ranks stores", () => {
  const overview = buildPlatformOverview({
    period: parsePeriod({ days: "30" }, now),
    ordered: [
      order("a", "2026-11-26", 20),
      order("a", "2026-11-22", 10),
      order("b", "2026-11-25", 60),
      order("b", "2026-10-18", 200), // período anterior
    ],
    collected: [{ day: "2026-11-27", currency_code: "usd", total: 20 }],
    buyers: [
      { day: "2026-11-27", count: 3 },
      { day: "2026-10-20", count: 1 },
    ],
    sellers: [
      { id: "a", name: "Ana", status: "open", day: "2026-11-01" },
      { id: "b", name: "Beto", status: "open", day: "2026-01-01" },
      { id: "c", name: "Carla", status: "open", day: "2026-01-01" },
      { id: "d", name: "Dani", status: "suspended", day: "2026-01-01" },
      { id: "e", name: "Eva", status: "pending_approval", day: "2026-10-10" },
    ],
    productsByStatus: { published: 3 },
    pendingPayments: 2,
  });
  assert.deepEqual(overview.orders, { current: 3, previous: 1 });
  assert.deepEqual(overview.revenue, { current: { USD: 90 }, previous: { USD: 200 } });
  // Ordered and paid are different money.
  assert.deepEqual(overview.collected.current, { USD: 20 });
  assert.deepEqual(overview.new_buyers, { current: 3, previous: 1 });
  assert.deepEqual(overview.new_stores, { current: 1, previous: 1 });
  assert.equal(overview.top_stores[0].name, "Beto");
  // Only Carla: Dani is suspended and Eva is not open yet.
  assert.equal(overview.stores_without_sales, 1);
  assert.deepEqual(overview.without_sales, [{ id: "c", name: "Carla" }]);
  assert.deepEqual(overview.stores.by_status, { open: 3, suspended: 1, pending_approval: 1 });
  assert.equal(overview.series.length, 30);
  assert.deepEqual(overview.series.at(-1), {
    day: "2026-11-27",
    orders: 0,
    ordered: {},
    collected: { USD: 20 },
  });
});

test("the period is made of days of Havana, chosen or the last ones", () => {
  assert.deepEqual(parsePeriod({ days: "7" }, now), {
    from: "2026-11-21",
    to: "2026-11-27",
    days: 7,
  });
  assert.equal(parsePeriod({ days: "5" }, now).days, 30);
  assert.deepEqual(parsePeriod({ from: "2026-02-27", to: "2026-03-01" }, now), {
    from: "2026-02-27",
    to: "2026-03-01",
    days: 3,
  });
  assert.throws(() => parsePeriod({ from: "2026-02-30" }, now), /no es válida/);
  assert.throws(() => parsePeriod({ to: "2026-02-20" }, now), /desde qué día/);
  assert.throws(() => parsePeriod({ from: "2026-03-02", to: "2026-03-01" }, now), /posterior/);
  assert.throws(() => parsePeriod({ from: "2024-01-01" }, now), /un año/);
});
