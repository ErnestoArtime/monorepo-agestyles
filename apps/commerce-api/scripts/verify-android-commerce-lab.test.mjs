import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAndroidLab } from "./verify-android-commerce-lab.mjs";
const env = {
  AGESTYLES_CI_DISPOSABLE: "true",
  EXPO_NO_DOTENV: "1",
  EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
  EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: "pk_synthetic",
  DATABASE_URL: "postgres://agestyles_lab:0000@127.0.0.1:15472/agestyles_mercur_lab",
};
test("no HTTP before all local-only gates pass", async () => {
  let calls = 0;
  for (const overrides of [
    { AGESTYLES_CI_DISPOSABLE: "false" },
    { EXPO_NO_DOTENV: "0" },
    { AG95_UPDATES_ORIGIN: "https://example.invalid" },
    { AGESTYLES_BUYER_EAS_PROJECT_ID: "project" },
    { EXPO_PUBLIC_MEDUSA_URL: "https://example.invalid" },
    { EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: "pk_lab_fixture" },
    { DATABASE_URL: "postgres://example.invalid/test" },
  ]) {
    await assert.rejects(
      checkAndroidLab({ ...env, ...overrides }, () => {
        calls++;
      }),
      /fresh local CI/,
    );
  }
  assert.equal(calls, 0);
});
test("GET only, no redirects and both sellers in stock and visible", async () => {
  const sellers = ["a2", "b2"].map((id) => ({ id, handle: "agestyles-lab-" + id }));
  const product = {
    id: "p",
    handle: "meridian-twin-strap-buckle-sandal",
    offers_count: 2,
    sellers,
  };
  let stocked = true;
  const mock = async (url, options) => {
    assert.equal(url.origin, env.EXPO_PUBLIC_MEDUSA_URL);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    const a = url.searchParams.get("seller_id") === "a2";
    return {
      ok: true,
      json: async () => ({
        regions: [{ id: "r", currency_code: "eur" }],
        sellers,
        offers: [
          {
            id: "o",
            sku: a ? "AGESTYLES-LAB-A2-COMMON-01" : "AGESTYLES-LAB-B2-COMMON-02",
            in_stock: a || stocked,
          },
        ],
        products: [product],
      }),
    };
  };
  assert.match(await checkAndroidLab(env, mock), /Stop at unsent address/);
  stocked = false;
  await assert.rejects(checkAndroidLab(env, mock), /unavailable/);
  stocked = true;
  product.sellers = sellers.slice(0, 1);
  await assert.rejects(checkAndroidLab(env, mock), /catalog card/);
});
