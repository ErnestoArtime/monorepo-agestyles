import assert from "node:assert/strict";
import { test } from "node:test";
import { probeSearch, validateProbeEnv } from "./storefront-search-probe.mjs";
const target = { id: "prod_target", title: "Meridian Wire Buckle Clog" };
const exclude = { id: "prod_exclude", title: "Meridian Clog Slide" };
function fake({
  omitTarget = false,
  includeExclude = false,
  wrongId = false,
  negativeNotEmpty = false,
} = {}) {
  const calls = [];
  const fetchJson = async (url) => {
    calls.push(url);
    if (url.pathname === "/store/regions")
      return { status: 200, data: { regions: [{ id: "reg_fixture", currency_code: "eur" }] } };
    const q = url.searchParams.get("q");
    let products = [target, exclude];
    if (q === "Wire Buckle" || q === target.title) {
      products = omitTarget ? [] : [wrongId ? { ...target, id: "prod_wrong" } : target];
      if (includeExclude) products.push(exclude);
    } else if (q) products = negativeNotEmpty ? [target] : [];
    return { status: 200, data: { products } };
  };
  return { calls, fetchJson };
}
test("q probe compares baseline IDs, excludes unrelated seed and hashes output", async () => {
  const direct = fake(),
    gateway = fake();
  const a = await probeSearch(direct.fetchJson, "http://127.0.0.1:19081");
  const b = await probeSearch(gateway.fetchJson, "http://127.0.0.1:19182");
  assert.deepEqual(a, b);
  assert.equal(a.length, 1);
  assert.deepEqual(
    a[0].queries.map((x) => [x.query, x.count, x.targetMatched, x.excludedMatched]),
    [
      ["Wire Buckle", 1, true, false],
      [target.title, 1, true, false],
      ["zz-ag348-no-such-product", 0, false, false],
    ],
  );
  assert.ok(direct.calls.every((url) => url.origin === "http://127.0.0.1:19081"));
  assert.ok(direct.calls.some((url) => url.searchParams.get("q") === "Wire Buckle"));
  assert.doesNotMatch(JSON.stringify(a), /prod_target|prod_exclude|reg_fixture/);
});
test("probe rejects stale or wrong result identity, missing target and false nonempty", async () => {
  for (const opts of [
    { omitTarget: true },
    { includeExclude: true },
    { wrongId: true },
    { negativeNotEmpty: true },
  ]) {
    await assert.rejects(probeSearch(fake(opts).fetchJson, "http://127.0.0.1:19081"));
  }
  await assert.rejects(probeSearch(fake().fetchJson, "https://example.test"));
});
test("guard requires GitHub disposable lab and explicit loopback", () => {
  const valid = {
    GITHUB_ACTIONS: "true",
    AGESTYLES_CI_DISPOSABLE: "true",
    EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
    EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: "pk_fake",
  };
  validateProbeEnv(valid);
  for (const options of [
    { GITHUB_ACTIONS: "false" },
    { AGESTYLES_CI_DISPOSABLE: "false" },
    { EXPO_PUBLIC_MEDUSA_URL: "https://external.test" },
    { EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY: "secret" },
  ])
    assert.throws(() => validateProbeEnv({ ...valid, ...options }));
});
