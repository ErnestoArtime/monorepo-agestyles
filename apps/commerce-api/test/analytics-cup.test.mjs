import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./analytics" ? "./analytics.ts" : specifier, context),
});
const { buildCupSummary } = await import("../src/lib/analytics-cup.ts");

const frozen = (m) => (m?.agestyles_settlement ? m.agestyles_settlement : null);
const toCup = (usd, rate, step) => Math.round((usd * rate) / step) * step;
const item = (price, quantity = 1) => ({ items: [{ unit_price: price, quantity }] });

test("agreeing in CUP is not collecting: only a confirmed payment is (V5)", () => {
  const agreed = (payment) => ({
    ...item(80),
    total: 83,
    payment,
    metadata: { agestyles_settlement: { amount: 80510, usd: 83 } },
  });
  const summary = buildCupSummary([agreed("rejected"), agreed("review")], null, 5, frozen, toCup);
  assert.deepEqual(summary.agreed, { count: 2, usd: 166, cup: 161020 });
  assert.deepEqual(summary.paid, { count: 0, usd: 0, cup: 0 });
});

test("orders agreed in CUP keep their frozen amount; the rest is an equivalent", () => {
  const summary = buildCupSummary(
    [
      {
        ...item(10),
        payment: "paid",
        metadata: { agestyles_settlement: { amount: 3800, usd: 10 } },
      },
      item(10),
      { ...item(5), status: "canceled" },
    ],
    { rate: 400, basis: "platform" },
    5,
    frozen,
    toCup,
  );
  // The frozen order used 380 CUP per USD, today's rate is 400: each stays with its own.
  assert.deepEqual(summary.paid, { count: 1, usd: 10, cup: 3800 });
  assert.deepEqual(summary.equivalent, { count: 1, usd: 10, cup: 4000 });
});

test("without a rate the equivalent has no CUP figure", () => {
  const summary = buildCupSummary([item(10)], null, 5, frozen, toCup);
  assert.equal(summary.equivalent.cup, null);
  assert.equal(summary.equivalent.count, 1);
});
