import assert from "node:assert/strict";
import { test } from "node:test";
import { reducedValue, saleSummary, salesByProduct, tierRows } from "../lib/product-discounts.ts";

const now = new Date("2026-12-28T17:00:00Z");
const live = { starts_at: null, ends_at: "2027-01-06T04:59:59.000Z" };
const later = { starts_at: "2026-12-30T05:00:00.000Z", ends_at: "2027-01-02T04:59:59.000Z" };

test("each product shows the sale running now before one still to start", () => {
  const labels = salesByProduct(
    [
      { product_id: "a", ...later },
      { product_id: "a", ...live },
      { product_id: "b", ...later },
    ],
    now,
  );
  assert.equal(labels.get("a"), "Rebajado hasta el 5 ene");
  assert.equal(labels.get("b"), "Rebaja desde el 30 dic");
});

test("the closed block says how much and how many variants", () => {
  const row = { variant_id: "v", offer_id: "o", price: 20, tiers: [], sale: null };
  const reduced = { ...row, sale: { ...live, amount: 16, before: 20 } };
  assert.equal(saleSummary([row], now), "Sin rebaja");
  assert.equal(saleSummary([reduced], now), "Rebajado hasta el 5 ene · -20 %");
  assert.equal(saleSummary([reduced, row], now), "Rebajado hasta el 5 ene · 1 de 2 variantes");
  assert.equal(saleSummary([{ ...reduced, price: 15 }], now), "Sin rebaja");
});

test("typed values accept a comma, and a half-filled quantity is not sent", () => {
  assert.deepEqual(reducedValue("amount", " 1,20 "), { amount: 1.2 });
  assert.equal(reducedValue("percent", "x"), null);
  assert.deepEqual(
    tierRows("amount", [
      { units: "10", value: "1,20" },
      { units: "", value: "" },
    ]),
    [{ min_quantity: 10, amount: 1.2 }],
  );
  assert.equal(tierRows("percent", [{ units: "10", value: "" }]), null);
  assert.deepEqual(tierRows("percent", []), []);
});
