import assert from "node:assert/strict";
import test from "node:test";
import { overviewBars } from "../lib/admin-overview.ts";
import { pendingCount, pendingRows } from "../lib/admin-pending.ts";

const day = (n, usd, orders = 1) => ({
  day: `2026-12-${String(n).padStart(2, "0")}`,
  orders,
  ordered: usd ? { USD: usd } : {},
  collected: {},
});

test("a long period joins days so that its bars fit, without losing money", () => {
  const month = Array.from({ length: 30 }, (_, i) => day(i + 1, 2));
  assert.equal(overviewBars(month, "ordered", "USD").bars.length, 30);
  const joined = overviewBars(month, "ordered", "USD", 7);
  assert.equal(joined.days, 5);
  assert.equal(
    joined.bars.reduce((sum, { value }) => sum + value, 0),
    60,
  );
  assert.deepEqual(joined.bars.at(-1), { from: "2026-12-26", to: "2026-12-30", value: 10 });
  assert.equal(overviewBars(month, "collected", "USD").top, 0);
  assert.equal(overviewBars(month, "orders", "USD").top, 1);
});

test("a queue that could not be counted is shown, and an empty one is not", () => {
  const pending = { stores: 2, payments: 0, products: null };
  const rows = pendingRows({
    ...Object.fromEntries(
      "categories catalogs reviews subdomains plan_payments plans_expired"
        .split(" ")
        .map((k) => [k, 0]),
    ),
    ...pending,
  });
  assert.deepEqual(
    rows.map(({ queue, count }) => [queue, count]),
    [
      ["stores", 2],
      ["products", null],
    ],
  );
  assert.equal(pendingCount(pending, ["stores", "products"]), 2);
  assert.equal(pendingCount(null, ["stores"]), 0);
});
