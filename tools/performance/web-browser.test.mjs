import assert from "node:assert/strict";
import { test } from "node:test";
import { localOrigin, validateConfig, summarize } from "./web-browser.mjs";

const fixture = {
  synthetic: true,
  sha: "a".repeat(40),
  fixtureRevision: "lab-v1",
  repeats: 1,
  scenarios: [
    {
      id: "tienda-inicio",
      app: "tienda",
      origin: "http://127.0.0.1:18081",
      path: "/",
      readyText: "Catálogo sintético",
    },
  ],
};

test("only local synthetic benchmark configuration is accepted", () => {
  assert.deepEqual([...validateConfig(fixture)], ["http://127.0.0.1:18081"]);
  assert.throws(() => validateConfig({ ...fixture, synthetic: false }));
  assert.throws(() => validateConfig({ ...fixture, sha: "main" }));
  assert.throws(() => localOrigin("https://tienda.eav-labs.com"));
  assert.throws(() => localOrigin("http://127.0.0.1@external.test"));
  assert.throws(() =>
    validateConfig({
      ...fixture,
      scenarios: [{ ...fixture.scenarios[0], path: "//external.test" }],
    }),
  );
});

test("summaries never treat missing values as zero", () => {
  assert.equal(summarize([null]), null);
  assert.equal(summarize([]), null);
  assert.deepEqual(summarize([10, 30, 20]), {
    count: 3,
    p50: 20,
    p95: 30,
    min: 10,
    max: 30,
  });
});
