import assert from "node:assert/strict";
import {
  DEFAULT_SELLER_CURRENCY,
  buildSettlement,
  cupToCharge,
  effectiveRate,
  normalizeSellerCurrency,
  priceLines,
  proofMatches,
  rateInBand,
  settlementExpired,
  validateSellerCurrency,
} from "../src/currency.ts";

/** Run with `node test/currency.test.ts` (Node 24 strips the types). */

// Effective rate: the platform's, adjusted, or the store's own inside the band.
assert.deepEqual(effectiveRate(400, null), { rate: 400, basis: "platform" });
assert.deepEqual(effectiveRate(400, { ...DEFAULT_SELLER_CURRENCY, adjust_pct: 2 }), {
  rate: 408,
  basis: "platform_adjusted",
});
const own = { ...DEFAULT_SELLER_CURRENCY, follow_platform: false, cup_per_usd: 420 };
assert.deepEqual(effectiveRate(400, own), { rate: 420, basis: "store" });
assert.deepEqual(
  effectiveRate(400, own, false),
  { rate: 400, basis: "platform" },
  "admin switch off",
);
assert.deepEqual(
  effectiveRate(300, own),
  { rate: 300, basis: "platform" },
  "out of the band after the platform moved",
);
assert.equal(effectiveRate(null, own), null);

// Band ±25 %.
assert.equal(rateInBand(500, 400), true);
assert.equal(rateInBand(500.1, 400), false);
assert.equal(rateInBand(300, 400), true);
assert.equal(rateInBand(299, 400), false);

// Validation of what a store saves.
let v = validateSellerCurrency({ follow_platform: false, cup_per_usd: 420 }, 400, true);
assert.ok(v.ok && v.settings.cup_per_usd === 420 && v.settings.rounding === 5);
v = validateSellerCurrency({ follow_platform: false, cup_per_usd: 700 }, 400, true);
assert.ok(!v.ok && /entre 300 y 500/.test(v.error));
v = validateSellerCurrency({ follow_platform: false, cup_per_usd: 420 }, 400, false);
assert.ok(!v.ok && /administración/.test(v.error));
v = validateSellerCurrency({ follow_platform: true, adjust_pct: 30 }, 400, true);
assert.ok(!v.ok && /±25/.test(v.error));
v = validateSellerCurrency({ follow_platform: true, adjust_pct: 3, rounding: 7 }, 400, true);
assert.ok(!v.ok && /redondeo/i.test(v.error));
v = validateSellerCurrency({ follow_platform: true }, null, true);
assert.ok(!v.ok && /todavía no tiene una tasa/.test(v.error));
// Following the platform clears any stored own rate.
v = validateSellerCurrency({ follow_platform: true, adjust_pct: -2, cup_per_usd: 420 }, 400, true);
assert.ok(v.ok && v.settings.cup_per_usd === null && v.settings.adjust_pct === -2);

// Whatever is stored is cleaned up.
assert.deepEqual(normalizeSellerCurrency(null), { ...DEFAULT_SELLER_CURRENCY, cup_prices: {} });
assert.equal(
  normalizeSellerCurrency({ follow_platform: false }).follow_platform,
  true,
  "no own rate to use",
);
assert.equal(normalizeSellerCurrency({ adjust_pct: 99 }).adjust_pct, 25);
assert.equal(normalizeSellerCurrency({ rounding: 3 }).rounding, 5);

// Amounts to charge are rounded to the step.
assert.equal(cupToCharge(10, 408, 5), 4080);
assert.equal(cupToCharge(10.01, 408, 5), 4085);
assert.equal(cupToCharge(10.01, 408, 1), 4084);
assert.equal(cupToCharge(-1, 408, 5), null);
assert.equal(cupToCharge(10, 0, 5), null);

// Two-currency price lines: one main amount, the other grey.
const norm = (text: string | null) => text?.replace(/\s/g, " ") ?? null;
let lines = priceLines(50, "usd", 395.5, 1);
assert.equal(norm(lines?.primary ?? null), "50,00 USD");
assert.equal(norm(lines?.secondary ?? null), "≈ 19.775 CUP");
lines = priceLines(50, "cup", 395.5, 5);
assert.equal(norm(lines?.primary ?? null), "19.775 CUP");
assert.equal(norm(lines?.secondary ?? null), "≈ 50,00 USD");
lines = priceLines(50, "cup", null);
assert.equal(norm(lines?.primary ?? null), "50,00 USD", "no rate: stays in USD");
assert.equal(lines?.secondary, null);
assert.equal(priceLines(undefined, "usd", 400), null);

// The frozen amount does not move and expires after 24 h.
const at = new Date("2026-12-07T12:00:00Z");
const snap = buildSettlement(20, { rate: 420, basis: "store" }, 5, at);
assert.ok(snap);
assert.equal(snap.amount, 8400);
assert.equal(snap.valid_until, "2026-12-08T12:00:00.000Z");
assert.equal(settlementExpired(snap, new Date("2026-12-08T11:59:00Z")), false);
assert.equal(settlementExpired(snap, new Date("2026-12-08T12:01:00Z")), true);
assert.equal(buildSettlement(-5, { rate: 420, basis: "store" }, 5, at), null);

// Proofs are accepted within 1 % of the frozen amount.
assert.equal(proofMatches(8400, snap), true);
assert.equal(proofMatches(8316, snap), true);
assert.equal(proofMatches(8315, snap), false);
assert.equal(proofMatches(8484, snap), true);
assert.equal(proofMatches(8485, snap), false);
assert.equal(proofMatches(0, snap), false);

console.log("currency: ok");

{
  const { readSettlement, buildSettlement, proofMatches } = await import("../src/currency.ts");
  const snap = buildSettlement(
    10,
    { rate: 400, basis: "platform" },
    5,
    new Date("2026-12-07T10:00:00Z"),
  );
  assert.ok(snap);
  assert.equal(snap.amount, 4000);
  assert.deepEqual(readSettlement({ agestyles_settlement: snap }), snap);
  assert.equal(readSettlement(null), null);
  assert.equal(readSettlement({ agestyles_settlement: { currency: "cup", amount: -1 } }), null);
  // 1 % either way: 3960..4040 pass, 4100 does not.
  assert.equal(proofMatches(3960, snap), true);
  assert.equal(proofMatches(4100, snap), false);
  // A later rate change cannot alter what was frozen: the snapshot carries its own rate.
  assert.equal(snap.rate, 400);
}

// AG-78 cup_price: a fixed CUP price replaces usd × rate, in the price lines and the settlement.
{
  const { priceLines, buildSettlement, normalizeCupPrices, normalizeSellerCurrency } =
    await import("../src/currency.ts");
  assert.equal(priceLines(10, "cup", 400, 5, 3500)?.primary.startsWith("3.500"), true);
  assert.equal(priceLines(10, "cup", 400, 5)?.primary.startsWith("4.000"), true);
  // 2 USD at a fixed 700 CUP each, the rest (3 USD) follows the rate: 1200 + 1400.
  const snap = buildSettlement(5, { rate: 400, basis: "platform" }, 5, new Date(), {
    usd: 2,
    cup: 1400,
  });
  assert.equal(snap?.amount, 2600);
  assert.equal(snap?.fixed_cup, 1400);
  assert.deepEqual(normalizeCupPrices({ a: 700.4, b: -1, c: "x", d: 2_000_000 }), { a: 700 });
  assert.deepEqual(normalizeSellerCurrency({ cup_prices: { a: 700 } }).cup_prices, { a: 700 });
}
