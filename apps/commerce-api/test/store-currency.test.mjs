import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPublicRates } from "../src/lib/currency-public.ts";

const exchange = {
  rate: 400,
  source: "elTOQUE",
  updated_at: "2026-12-07T10:00:00.000Z",
  source_updated_at: null,
};
const sellers = [
  { id: "sel_plain", metadata: null },
  {
    id: "sel_own",
    metadata: { agestyles_currency: { follow_platform: false, cup_per_usd: 420, rounding: 10 } },
  },
  { id: "sel_adj", metadata: { agestyles_currency: { follow_platform: true, adjust_pct: 2 } } },
  { id: "sel_far", metadata: { agestyles_currency: { follow_platform: false, cup_per_usd: 900 } } },
];

test("public rates list only the stores whose rate or rounding is not the default", async () => {
  const { platform, stores } = await buildPublicRates(exchange, true, sellers);
  assert.equal(platform.rate, 400);
  assert.deepEqual(Object.keys(stores).sort(), ["sel_adj", "sel_own"]);
  assert.deepEqual(stores.sel_own, { rate: 420, basis: "store", rounding: 10 });
  assert.deepEqual(stores.sel_adj, { rate: 408, basis: "platform_adjusted", rounding: 5 });
});

test("a rate out of the band is ignored; with the switch off own rates are ignored but rounding stays", async () => {
  const on = await buildPublicRates(exchange, true, sellers);
  assert.equal(on.stores.sel_far, undefined, "900 is out of ±25 % of 400");
  const off = await buildPublicRates(exchange, false, sellers);
  assert.deepEqual(off.stores.sel_own, { rate: 400, basis: "platform", rounding: 10 });
  assert.equal(off.stores.sel_adj.rate, 408);
});

test("without a platform rate there is nothing to show", async () => {
  assert.deepEqual(await buildPublicRates(null, true, sellers), { platform: null, stores: {}, offer_prices: {} });
});

test("fixed CUP prices of offers are published even when the store follows the platform", async () => {
  const rates = await buildPublicRates(exchange, true, [
    { id: "sel_a", metadata: { agestyles_currency: { cup_prices: { off_1: 3500, off_2: -4 } } } },
  ]);
  assert.deepEqual(rates.offer_prices, { off_1: 3500 });
  assert.deepEqual(rates.stores, {});
});
