import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effectivePrice,
  parseReducedPrice,
  parseSalePeriod,
  parseTiers,
  percentOff,
  saleNote,
  shortDay,
} from "../src/discounts.ts";

const now = new Date("2026-12-28T17:00:00Z");
const sale = { amount: 16, before: 20, starts_at: null, ends_at: "2027-01-06T04:59:59.000Z" };
const tiers = [
  { min_quantity: 5, amount: 17 },
  { min_quantity: 10, amount: 12 },
];

test("the buyer pays the best of sale and quantity, never both", () => {
  const offer = { price: 20, sale, tiers };
  assert.deepEqual(effectivePrice(offer, 1, now), {
    amount: 16,
    before: 20,
    reason: "sale",
    ends_at: sale.ends_at,
  });
  assert.equal(effectivePrice(offer, 5, now).amount, 16);
  assert.deepEqual(effectivePrice(offer, 10, now), {
    amount: 12,
    before: 20,
    reason: "quantity",
    ends_at: null,
  });
  assert.equal(effectivePrice({ ...offer, sale: null }, 4, now).before, null);
});

test("a sale starts and ends on its own, and stops counting under a lower normal price", () => {
  const offer = { price: 20, sale, tiers: [] };
  assert.equal(effectivePrice(offer, 1, new Date("2027-01-06T04:59:59Z")).amount, 16);
  assert.equal(effectivePrice(offer, 1, new Date("2027-01-06T05:00:00Z")).amount, 20);
  const later = { ...sale, starts_at: "2026-12-30T05:00:00.000Z" };
  assert.equal(effectivePrice({ ...offer, sale: later }, 1, now).reason, null);
  assert.deepEqual(effectivePrice({ ...offer, price: 15 }, 1, now), {
    amount: 15,
    before: null,
    reason: null,
    ends_at: null,
  });
});

test("raising the normal price during a sale does not inflate the crossed-out one", () => {
  assert.equal(effectivePrice({ price: 40, sale, tiers: [] }, 1, now).before, 20);
});

test("the store may keep the end to itself: it is not shown, and the sale ends all the same", () => {
  const offer = { price: 20, sale: { ...sale, hide_end: true as const }, tiers: [] };
  assert.deepEqual(effectivePrice(offer, 1, now), {
    amount: 16,
    before: 20,
    reason: "sale",
    ends_at: null,
  });
  assert.equal(effectivePrice(offer, 1, new Date("2027-01-06T05:00:00Z")).amount, 20);
  assert.equal(saleNote(20, 16, sale.ends_at), "-20 % · Hasta el 5 ene");
  assert.equal(saleNote(20, 16, null), "-20 %");
  assert.equal(saleNote(20, 19.99, null), "Rebajado");
});

test("percentages round down", () => {
  assert.equal(percentOff(20, 16), 20);
  assert.equal(percentOff(3, 2), 33);
  assert.equal(percentOff(20, 19.99), 0);
});

test("a reduced price is always below the normal one", () => {
  assert.equal(parseReducedPrice({ percent: 20 }, 19.99), 15.99);
  assert.equal(parseReducedPrice({ amount: 16 }, 20), 16);
  for (const raw of [
    { amount: 20 },
    { amount: 0 },
    { amount: 1.234 },
    { percent: 0 },
    { percent: 12.5 },
    { percent: 91 },
    { amount: 5, percent: 5 },
    {},
  ])
    assert.throws(() => parseReducedPrice(raw, 20));
  assert.throws(() => parseReducedPrice({ percent: 1 }, 0.01));
});

test("dates are whole days in La Habana, with a mandatory end of at most 90 days", () => {
  assert.deepEqual(parseSalePeriod({ ends_on: "2027-01-05" }, now), {
    starts_at: null,
    ends_at: "2027-01-06T04:59:59.000Z",
  });
  assert.equal(
    parseSalePeriod({ starts_on: "2026-12-30", ends_on: "2026-12-30" }, now).starts_at,
    "2026-12-30T05:00:00.000Z",
  );
  assert.equal(
    parseSalePeriod({ starts_on: "2026-12-28", ends_on: "2026-12-28" }, now).starts_at,
    null,
  );
  assert.ok(parseSalePeriod({ ends_on: "2027-03-28" }, now));
  for (const raw of [
    {},
    { ends_on: "2027-03-29" },
    { ends_on: "2026-12-27" },
    { ends_on: "2027-02-31" },
    { starts_on: "2026-12-27", ends_on: "2026-12-30" },
    { starts_on: "2026-12-31", ends_on: "2026-12-30" },
    { starts_on: "2027-06-01", ends_on: "2027-06-02" },
  ])
    assert.throws(() => parseSalePeriod(raw, now), JSON.stringify(raw));
  assert.match(shortDay("2027-01-06T04:59:59.000Z"), /^5 ene$/);
});

test("tiers are at most three, distinct and cheaper each time", () => {
  assert.deepEqual(
    parseTiers(
      [
        { min_quantity: 10, percent: 40 },
        { min_quantity: 5, amount: 17 },
      ],
      20,
    ),
    tiers,
  );
  assert.deepEqual(parseTiers([], 20), []);
  const tier = (min_quantity: unknown, amount: number) => ({ min_quantity, amount });
  for (const raw of [
    null,
    [tier(1, 10)],
    [tier(2.5, 10)],
    [tier(2, 20)],
    [tier(2, 10), tier(2, 9)],
    [tier(2, 10), tier(5, 10)],
    [tier(2, 10), tier(3, 9), tier(4, 8), tier(5, 7)],
  ])
    assert.throws(() => parseTiers(raw, 20));
});
