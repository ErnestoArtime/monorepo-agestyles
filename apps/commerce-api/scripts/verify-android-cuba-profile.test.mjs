/**
 * AG-118 • dry-run only. Never import or execute the transformed seed scripts.
 * Separate, disposable CU job only; these recipes don't edit the baseline.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sources = {
  seed: read("../src/scripts/seed.ts"),
  sellers: read("../../../tools/scripts/verify-multistore-memberships.mjs"),
  offers: read("../src/scripts/seed-lab-multistore-offers.ts"),
  checkout: read("./verify-mixed-checkout-buyer-ownership.mjs"),
  preflight: read("./verify-android-commerce-lab.mjs"),
};
const profile = {
  name: "cu-usd-dry-run",
  origin: "http://127.0.0.1:19081",
  database: "agestyles_mercur_lab",
  isolated: true,
  initialRegions: 0,
  delivery: "manual_manual",
  payment: "pp_system_default",
  push: false,
  email: false,
  ota: false,
};
function replace(source, oldValue, newValue, count = 1) {
  assert.equal(source.split(oldValue).length - 1, count, "Seed drift: " + oldValue);
  return source.replaceAll(oldValue, () => newValue);
}
const eur = 'currency_code: "eur"';
const usd = 'currency_code: "usd"';

function plan(input, config) {
  assert.deepEqual(config, profile, "Fresh isolated dry run only");
  let seed = replace(
    input.seed,
    'const countries = ["gb", "de", "dk", "se", "fr", "es", "it"];',
    'const countries = ["cu"];',
  );
  seed = replace(
    seed,
    'name: "Europe",\n            ' + eur,
    'name: "Cuba LAB",\n            ' + usd,
    2,
  );
  seed = replace(
    seed,
    eur + ",\n          is_default: true,\n        },\n        {\n          " + usd,
    usd + ",\n          is_default: true,\n        },\n        {\n          " + eur,
  );
  seed = replace(seed, eur + ",\n          description:", usd + ",\n          description:");
  seed = replace(seed, "${sellerConfig.name} Europe", "${sellerConfig.name} Cuba LAB");
  const sellers = replace(input.sellers, eur, usd);
  let offers = replace(input.offers, eur, usd, 4);
  offers = replace(offers, 'country_code: "es"', 'country_code: "cu"', 2);
  offers = replace(offers, '"Madrid"', '"La Habana"');
  offers = replace(offers, "} Spain", "} Cuba LAB");
  offers = replace(offers, "The EUR region", "The USD region");
  let checkout = replace(input.checkout, 'currency_code === "eur"', 'currency_code === "usd"');
  checkout = replace(checkout, "seeded EUR", "seeded USD");
  checkout = replace(checkout, '"Madrid"', '"Playa"');
  checkout = replace(checkout, '"28001"', '"11300"');
  checkout = replace(checkout, 'country_code: "es"', 'country_code: "cu"');
  let preflight = replace(
    input.preflight,
    'region.currency_code === "eur"',
    'region.currency_code === "usd" && regions.length === 1 && region.countries?.some(c=>c.iso_2==="cu")',
  );
  preflight = replace(preflight, "EUR in Spain", "USD in Cuba");
  preflight = replace(
    preflight,
    "EUR/Spain shipping does not cover Cuba.",
    "CU shipping must be independently verified.",
  );
  return { seed, sellers, offers, checkout, preflight };
}

test("Cuba profile uses one region and USD prices without dropping multi-currency catalog rows", () => {
  const original = { ...sources };
  const lab = plan(sources, profile);
  assert.deepEqual(sources, original);
  assert.match(lab.seed, /const countries = \["cu"\]/);
  assert.match(lab.seed, /amount: eur, currency_code: "eur"/);
  assert.match(lab.seed, /amount: usd, currency_code: "usd"/);
  assert.match(lab.seed, /payment_providers: \["pp_system_default"\]/);
  assert.match(lab.offers, /geo_zones: \[\{ country_code: "cu", type: "country"/);
  assert.match(lab.offers, /provider_id: "manual_manual"/);
  assert.match(lab.offers, /amount: 49, currency_code: "usd"/);
  assert.match(lab.offers, /amount: 51, currency_code: "usd"/);
  assert.match(lab.offers, /currency_code: "usd", amount: 7/);
  assert.doesNotMatch(
    lab.offers + lab.checkout + lab.sellers,
    /currency_code: "eur"|country_code: "es"/,
  );
  assert.match(lab.checkout, /city: "Playa"/);
  assert.match(lab.preflight, /regions.length === 1/);
});
test("reject impure profiles or upstream seed drift", () => {
  for (const delta of [
    { initialRegions: 1 },
    { isolated: false },
    { push: true },
    { email: true },
    { ota: true },
    { payment: "other" },
    { origin: "https://example.invalid" },
  ]) {
    assert.throws(() => plan(sources, { ...profile, ...delta }), /Fresh isolated/);
  }
  assert.throws(() => plan({ ...sources, offers: "" }, profile), /Seed drift/);
});
