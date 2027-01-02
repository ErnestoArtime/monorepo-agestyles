import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import "./fixtures/relative-ts.mjs";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@agestyles/domain/discounts")
      return {
        url: new URL("../../../packages/domain/src/discounts.ts", import.meta.url).href,
        shortCircuit: true,
      };
    if (specifier === "@agestyles/domain/havana")
      return {
        url: new URL("../../../packages/domain/src/havana.ts", import.meta.url).href,
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { prepareCandidateSaleOffers, projectCandidateSaleBadges, candidateSaleIdentitySql } =
  await import("../src/lib/seller-product-candidate-sale-probe.ts");
const ownGraph = [
  { id: "o1", seller_id: "A", product_id: "p1", variant_id: "v1", priceSetId: "ps1" },
  { id: "o2", seller_id: "A", product_id: "p1", variant_id: "v2", priceSetId: "ps2" },
];
const privateRows = [
  { product_id: "p1", variant_id: "v1", price: 40, currency_code: "usd" },
  { product_id: "p1", variant_id: "v2", price: 40, currency_code: "usd" },
];
const own = prepareCandidateSaleOffers("A", ownGraph, privateRows);
const now = new Date("2027-01-02T12:00:00Z");
const activeStart = "2027-01-02T10:00:00.000Z",
  futureStart = "2027-01-03T10:00:00.000Z",
  end = "2027-01-04T10:00:00.000Z";
const list = (id, offer = "o1", set = "ps1", amount = 35, start = activeStart, endAt = end) => ({
  id,
  status: "active",
  type: "sale",
  starts_at: start,
  ends_at: endAt,
  metadata: { normal_price: 40 },
  prices: [
    {
      amount,
      currency_code: "usd",
      price_set_id: set,
      price_rules: [{ attribute: "offer_id", value: offer }],
    },
  ],
});
test("sale candidates exact own offer and price set, active first; only badge when below base", async () => {
  const mapping = new Map([
    ["l1", "o1"],
    ["l2", "o1"],
  ]);
  assert.deepEqual(
    await projectCandidateSaleBadges(
      own,
      mapping,
      [list("l2", "o1", "ps1", 34, futureStart), list("l1")],
      now,
    ),
    [{ product_id: "p1", starts_at: activeStart, ends_at: end }],
  );
  assert.deepEqual(
    await projectCandidateSaleBadges(own, mapping, [list("l1", "o1", "ps1", 40)], now),
    [],
  );
  assert.throws(() => prepareCandidateSaleOffers("B", ownGraph, privateRows));
});
test("foreign, missing set, multi-price and unspecified conflicting ties fail closed", async () => {
  const mapping = new Map([
    ["l1", "o1"],
    ["l2", "o1"],
    ["l3", "o2"],
  ]);
  await assert.rejects(projectCandidateSaleBadges(own, mapping, [list("foreign")], now), /Foreign/);
  await assert.rejects(
    projectCandidateSaleBadges(own, mapping, [list("l1", "o2")], now),
    /own offer/,
  );
  await assert.rejects(
    projectCandidateSaleBadges(own, mapping, [list("l1", "o1", "other")], now),
    /price set/,
  );
  const multi = list("l1");
  multi.prices.push(multi.prices[0]);
  await assert.rejects(projectCandidateSaleBadges(own, mapping, [multi], now), /multiplicity/);
  await assert.rejects(
    projectCandidateSaleBadges(own, mapping, [list("l1"), list("l2", "o1", "ps1", 34)], now),
    /Ambiguous legacy sale/,
  );
  await assert.rejects(
    projectCandidateSaleBadges(
      own,
      mapping,
      [list("l1"), list("l3", "o2", "ps2", 35, futureStart)],
      now,
    ),
    /Ambiguous product sale/,
  );
});
test("identity query requires seller, exact offer rule, exact price set, soft deletes and list relation", () => {
  assert.match(candidateSaleIdentitySql, /o.seller_id = :seller and o.deleted_at is null/);
  assert.match(
    candidateSaleIdentitySql,
    /r.value = v.offer_id and r.attribute = 'offer_id' and r.deleted_at is null/,
  );
  assert.match(candidateSaleIdentitySql, /p.price_set_id = v.price_set_id/);
  assert.match(candidateSaleIdentitySql, /p.deleted_at is null and p.price_list_id is not null/);
});
