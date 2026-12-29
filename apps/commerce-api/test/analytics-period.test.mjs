import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import * as havana from "@agestyles/domain/havana";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      /^\.\/(analytics-period|order-list)$/.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    ),
  load: (url, context, next) =>
    url.endsWith("/order-list.ts")
      ? { format: "module", source: "export const orderMoney = 0;", shortCircuit: true }
      : next(url, context),
});
const { analyticsPeriod, weekStart } = await import("../src/lib/analytics-period.ts");
const { sumSales } = await import("../src/lib/sales-summary.ts");

const iso = (period) =>
  Object.fromEntries(Object.entries(period).map(([key, at]) => [key, at.toISOString()]));
// 29 Dec 2026, 21:30 in La Habana: already the 30th in UTC.
const night = new Date("2026-12-30T02:30:00Z");

test("7 days are seven whole days of La Habana against the seven before", () => {
  assert.deepEqual(iso(analyticsPeriod({ from: "2026-12-23", to: "2026-12-29" }, night, havana)), {
    from: "2026-12-23T05:00:00.000Z",
    to: "2026-12-30T02:30:00.000Z",
    previousFrom: "2026-12-16T05:00:00.000Z",
    // Up to the same hour, so both last the same.
    previousTo: "2026-12-23T02:30:00.000Z",
  });
});

test("an installed app sends moments and gets the same whole days", () => {
  const moments = {
    from: new Date(night.getTime() - 6 * 86_400_000).toISOString(),
    to: night.toISOString(),
  };
  assert.deepEqual(
    iso(analyticsPeriod(moments, night, havana)),
    iso(analyticsPeriod({ from: "2026-12-23", to: "2026-12-29" }, night, havana)),
  );
});

test("today is compared with yesterday until this hour", () => {
  const { previousFrom, previousTo } = analyticsPeriod(
    { from: "2026-12-29", to: "2026-12-29" },
    night,
    havana,
  );
  assert.equal(previousFrom.toISOString(), "2026-12-28T05:00:00.000Z");
  assert.equal(previousTo.toISOString(), "2026-12-29T02:30:00.000Z");
});

test("the change of clocks moves midnight, and a finished period ends with its last day", () => {
  // Cuba goes to summer time on 8 March 2026 and back on 1 November 2026.
  const spring = analyticsPeriod({ from: "2026-03-08", to: "2026-03-08" }, night, havana);
  assert.equal(spring.from.toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(spring.to.toISOString(), "2026-03-09T03:59:59.999Z");
  const autumn = analyticsPeriod({ from: "2026-11-01", to: "2026-11-01" }, night, havana);
  assert.equal(autumn.from.toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(autumn.to.toISOString(), "2026-11-02T04:59:59.999Z");
  assert.equal(autumn.previousTo.toISOString(), "2026-11-01T03:59:59.999Z");
});

test("odd dates fall back to the last 30 days and never reach the future", () => {
  const usual = iso(analyticsPeriod({}, night, havana));
  assert.equal(usual.from, "2026-11-30T05:00:00.000Z");
  assert.deepEqual(iso(analyticsPeriod({ from: "x", to: "2027-05-01" }, night, havana)), usual);
});

test("the week starts on Monday, also on a Sunday", () => {
  assert.equal(weekStart("2026-12-29"), "2026-12-28");
  assert.equal(weekStart("2026-12-28"), "2026-12-28");
  assert.equal(weekStart("2027-01-03"), "2026-12-28");
});

test("only what is paid counts as collected, and a canceled order is no sale", () => {
  const at = new Date("2026-12-29T15:00:00Z");
  const sales = [
    { created_at: at, total: 83, payment: "rejected" },
    { created_at: at, total: 18, payment: "paid" },
    { created_at: at, total: 50, payment: "none" },
    { created_at: new Date("2026-12-28T15:00:00Z"), total: 7, payment: "paid" },
  ];
  assert.deepEqual(sumSales(sales, new Date("2026-12-29T05:00:00Z")), {
    amount: 101,
    count: 2,
    collected: 18,
  });
});
