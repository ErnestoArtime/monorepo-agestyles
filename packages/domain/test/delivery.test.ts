import assert from "node:assert/strict";
import {
  DEFAULT_DELIVERY_SETTINGS,
  distanceKm,
  effectiveTariff,
  parseDeliverySettings,
  parseStoreDelivery,
  quoteDelivery,
  tariffToUsd,
  validPoint,
} from "../src/delivery.ts";

const invalid = (run: () => unknown, pattern: RegExp) => assert.throws(run, pattern);

// Settings
const settings = parseDeliverySettings({
  mode: "municipality",
  allow_store_prices: true,
  municipality_fees: { playa: "3,5", Cerro: 2, Regla: "" },
  distance: { base: 1, per_km: 0.5, max_km: 15 },
});
assert.deepEqual(settings.municipality_fees, { Playa: 3.5, Cerro: 2 });
invalid(() => parseDeliverySettings({ mode: "otro" }), /Elige cómo/);
invalid(() => parseDeliverySettings({ mode: "municipality" }), /al menos un municipio/);
invalid(() => parseDeliverySettings({ mode: "distance" }), /precio base/);
invalid(
  () => parseDeliverySettings({ mode: "fixed", municipality_fees: { Santiago: 1 } }),
  /no válido/,
);
invalid(
  () => parseDeliverySettings({ mode: "fixed", municipality_fees: { Playa: -1 } }),
  /entre 0/,
);
assert.equal(parseDeliverySettings({ mode: "fixed" }).mode, "fixed");

// Store prices only count when allowed and chosen
const own = parseStoreDelivery({ use_own: true, municipality_fees: { Playa: 1 } }, "municipality");
assert.equal(effectiveTariff(settings, own).municipality_fees.Playa, 1);
assert.equal(
  effectiveTariff({ ...settings, allow_store_prices: false }, own).municipality_fees.Playa,
  3.5,
);
assert.equal(effectiveTariff(settings, { ...own, use_own: false }).municipality_fees.Playa, 3.5);
// Its own prices by municipality do not price a marketplace that now charges by distance: with them
// the delivery cost nothing.
const byDistance = { ...settings, mode: "distance" as const };
assert.equal(
  effectiveTariff(byDistance, { ...own, distance: { base: 0, per_km: 0, max_km: null } }),
  byDistance,
);
invalid(() => parseStoreDelivery({ use_own: true }, "municipality"), /al menos un municipio/);

// Quotes
const base = {
  tariff: settings,
  fixedAmount: 3,
  municipality: null,
  destination: null,
  origin: null,
};
assert.deepEqual(quoteDelivery({ ...base, mode: "fixed" }), { ok: true, amount: 3, detail: null });
assert.deepEqual(quoteDelivery({ ...base, mode: "fixed", fixedAmount: null }), {
  ok: false,
  reason: "no_price",
});
assert.deepEqual(quoteDelivery({ ...base, mode: "municipality", municipality: "PLAYA" }), {
  ok: true,
  amount: 3.5,
  detail: "Playa",
});
assert.deepEqual(quoteDelivery({ ...base, mode: "municipality", municipality: "Regla" }), {
  ok: false,
  reason: "municipality_not_covered",
});
assert.deepEqual(quoteDelivery({ ...base, mode: "municipality", municipality: "La Habana" }), {
  ok: false,
  reason: "no_municipality",
});

const capitol = { lat: 23.1353, lng: -82.3597 };
const miramar = { lat: 23.1175, lng: -82.4241 };
const km = distanceKm(capitol, miramar);
assert.ok(km > 6.5 && km < 7.2, String(km));
const quote = quoteDelivery({ ...base, mode: "distance", origin: capitol, destination: miramar });
assert.ok(quote.ok);
assert.equal(
  quote.ok && quote.detail,
  `${(Math.ceil(km * 10) / 10).toFixed(1).replace(".", ",")} km`,
);
assert.equal(
  quote.ok && quote.amount,
  Math.round((1 + 0.5 * (Math.ceil(km * 10) / 10)) * 100) / 100,
);
assert.deepEqual(quoteDelivery({ ...base, mode: "distance", destination: miramar }), {
  ok: false,
  reason: "store_without_location",
});
assert.deepEqual(quoteDelivery({ ...base, mode: "distance", origin: capitol }), {
  ok: false,
  reason: "no_location",
});
assert.deepEqual(
  quoteDelivery({
    ...base,
    mode: "distance",
    origin: capitol,
    destination: { lat: 23.4, lng: -82.0 },
  }),
  { ok: false, reason: "too_far" },
);

assert.equal(validPoint({ lat: "", lng: "" }), null);
assert.equal(validPoint({ lat: 91, lng: 0 }), null);
assert.deepEqual(validPoint({ lat: "23.1", lng: "-82.3" }), { lat: 23.1, lng: -82.3 });
assert.equal(DEFAULT_DELIVERY_SETTINGS.mode, "fixed");
console.log("PASS: tarifas de entrega por municipio y distancia");

// AG-78: a tariff typed in CUP follows the rate by itself.
{
  const cup = parseDeliverySettings({
    mode: "municipality",
    currency: "cup",
    municipality_fees: { Playa: 1200 },
  });
  assert.equal(cup.currency, "cup");
  assert.deepEqual(tariffToUsd(cup, 400)?.municipality_fees, { Playa: 3 });
  assert.deepEqual(tariffToUsd(cup, 480)?.municipality_fees, { Playa: 2.5 });
  assert.equal(tariffToUsd(cup, null), null);
  // USD tariffs pass through untouched, with or without a rate.
  const usd = parseDeliverySettings({ mode: "municipality", municipality_fees: { Playa: 3 } });
  assert.equal(usd.currency, "usd");
  assert.equal(tariffToUsd(usd, null), usd);
  invalid(
    () => parseDeliverySettings({ mode: "municipality", municipality_fees: { Playa: 2_000_000 } }),
    /entre 0 y/,
  );
}

for (const value of ["   ", false, [], {}]) {
  assert.equal(validPoint({ lat: value, lng: "-82" }), null);
  assert.equal(validPoint({ lat: 23, lng: value }), null);
}
invalid(
  () => parseDeliverySettings({ mode: "municipality", municipality_fees: { Playa: "  " } }),
  /al menos un municipio/,
);
assert.deepEqual(
  quoteDelivery({
    ...base,
    mode: "distance",
    tariff: DEFAULT_DELIVERY_SETTINGS,
    origin: capitol,
    destination: miramar,
  }),
  { ok: false, reason: "no_price" },
);
assert.deepEqual(quoteDelivery({ ...base, mode: "fixed", fixedAmount: -1 }), {
  ok: false,
  reason: "no_price",
});

const road = parseStoreDelivery(
  {
    use_own: true,
    currency: "cup",
    distance: { base: 200, per_km: 100, max_km: 7, by_route: true },
  },
  "distance",
);
assert.equal(road.distance.by_route, true);
assert.equal(tariffToUsd(road, 200)?.distance.by_route, true);
assert.deepEqual(
  quoteDelivery({ ...base, mode: "distance", tariff: road, origin: capitol, destination: miramar }),
  { ok: false, reason: "route_unavailable" },
);
