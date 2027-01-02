import assert from "node:assert/strict";
import { test } from "node:test";
import {
  localOrigin,
  validateConfig,
  summarize,
  navigation,
  profileFailureDiagnostic,
} from "./web-browser.mjs";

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

const privateMarker =
  "https://example.test/secret?token=bogus email=no-one@example.test body=secret";
function fakeNavigation({ status = 200, failAt, final = "http://127.0.0.1:18081/" } = {}) {
  const fail = () => {
    throw new Error(privateMarker);
  };
  const page = {
    goto: async () => {
      if (failAt === "navigation-request") fail();
      return { status: () => status, ok: () => status === 200 };
    },
    getByText: () => ({
      first: () => ({
        waitFor: async () => {
          if (failAt === "seed-title") fail();
        },
      }),
    }),
    url: () => final,
    evaluate: async () => {
      if (failAt === "measurement") fail();
      return { lcpObservedMs: null, viewportOverflowPx: 0 };
    },
    screenshot: async () => {
      if (failAt === "capture") fail();
    },
  };
  const cdp = { on: () => {}, off: () => {}, send: async () => ({ metrics: [] }) };
  return () => navigation(page, cdp, fixture.scenarios[0], "/tmp", "fake", true);
}

test("profile failure diagnostics classify exact safe phase and never retain private text", async () => {
  const cases = [
    [{ failAt: "navigation-request" }, "navigation-request", {}],
    [{ status: 404 }, "navigation-status", { status: 404 }],
    [{ failAt: "seed-title" }, "seed-title", { status: 200, seedTitleVisible: false }],
    [
      { final: privateMarker },
      "route",
      { status: 200, seedTitleVisible: true, expectedOrigin: false, expectedPath: false },
    ],
    [
      { failAt: "measurement" },
      "measurement",
      { status: 200, seedTitleVisible: true, expectedOrigin: true, expectedPath: true },
    ],
    [
      { failAt: "capture" },
      "capture",
      { status: 200, seedTitleVisible: true, expectedOrigin: true, expectedPath: true },
    ],
  ];
  for (const [options, code, evidence] of cases) {
    await assert.rejects(fakeNavigation(options), (error) => {
      const diagnostic = profileFailureDiagnostic(error);
      assert.deepEqual(diagnostic, { code, evidence });
      assert.equal(JSON.stringify(diagnostic).includes("secret"), false);
      assert.equal(JSON.stringify(diagnostic).includes("example.test"), false);
      return true;
    });
  }
  assert.deepEqual(profileFailureDiagnostic(new Error(privateMarker)), {
    code: "profile-setup",
    evidence: {},
  });
  assert.equal((await fakeNavigation()()).viewportOverflowPx, 0);
});
