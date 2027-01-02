import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  localOrigin,
  validateConfig,
  summarize,
  navigation,
  profileFailureDiagnostic,
  compareInteraction,
  run,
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

test("neither public nor authenticated browser profiles access raw tracing", async () => {
  const output = await mkdtemp(join(tmpdir(), "ag327-no-raw-trace-"));
  let traceAccesses = 0;
  const chromium = {
    launch: async () => ({
      version: () => "fake",
      close: async () => {},
      newContext: async () => {
        let currentUrl;
        const page = {
          on: () => {},
          goto: async (url) => {
            currentUrl = url;
            return { ok: () => true, status: () => 200 };
          },
          getByText: () => ({ first: () => ({ waitFor: async () => {} }) }),
          url: () => currentUrl,
          evaluate: async () => ({ viewportOverflowPx: 0 }),
          screenshot: async () => {},
        };
        return {
          route: async () => {},
          routeWebSocket: async () => {},
          addInitScript: async () => {},
          newPage: async () => page,
          newCDPSession: async () => ({
            on: () => {},
            off: () => {},
            send: async () => ({ metrics: [] }),
          }),
          close: async () => {},
          get tracing() {
            traceAccesses++;
            return assert.fail("Raw tracing must not be accessed");
          },
        };
      },
    }),
  };
  try {
    const report = await run(
      {
        ...fixture,
        scenarios: [
          ...fixture.scenarios,
          {
            ...fixture.scenarios[0],
            id: "negocio-sintetico",
            app: "negocio",
            storageState: "private-synthetic-storage.json",
          },
        ],
      },
      output,
      chromium,
    );
    assert.equal(report.ok, true);
    assert.equal(report.samples.length, 24);
    assert.equal(traceAccesses, 0);
    assert.match(report.tracePolicy, /disabled for all profiles/);
    assert.doesNotMatch(
      await readFile(join(output, "report.json"), "utf8"),
      /private-synthetic-storage/,
    );
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test("comparison search rejects consent without analytics and requires stable target/exclusion", async () => {
  let rejected = false,
    filtered = false;
  const make = (isVisible, extra = {}) => ({
    filter() {
      return this;
    },
    first() {
      return this;
    },
    isVisible: async () => isVisible(),
    waitFor: async ({ state }) => assert.equal(isVisible(), state === "visible"),
    ...extra,
  });
  const page = {
    on: () => {},
    off: () => {},
    evaluate: async (fn) => (fn.toString().includes("matchMedia") ? true : 0),
    url: () => "http://127.0.0.1:18081/",
    getByText: (text) =>
      text === "Rechazar"
        ? make(() => !rejected, {
            click: async () => {
              rejected = true;
            },
          })
        : text === "Fixture A"
          ? make(() => true)
          : make(() => !filtered),
    getByPlaceholder: () =>
      make(() => true, {
        fill: async (value) => {
          assert.equal(value, "A");
          filtered = true;
        },
        inputValue: async () => (filtered ? "A" : ""),
      }),
    screenshot: async () => {},
  };
  const scenario = {
    app: "tienda",
    origin: "http://127.0.0.1:18081",
    path: "/",
    interaction: {
      placeholder: "Buscar",
      query: "A",
      target: "Fixture A",
      exclude: "Fixture B",
      consent: "reject",
    },
  };
  const result = await compareInteraction(
    page,
    scenario,
    "cold-context",
    "reduce",
    "/tmp",
    "fake",
    false,
  );
  assert.equal(result.reducedMotionVerified, true);
  assert.equal(result.interactionVerified, true);
  assert.equal(result.consentState, "rejected");
  assert.ok(Number.isFinite(result.searchResultMs) && result.searchResultMs >= 0);
  filtered = false;
  assert.equal(
    (await compareInteraction(page, scenario, "warm-context", "reduce", "/tmp", "fake", false))
      .consentState,
    "rejected",
  );
  await assert.rejects(
    compareInteraction(page, scenario, "warm-context", "no-preference", "/tmp", "fake", false),
    (error) => profileFailureDiagnostic(error).code === "reduced-motion",
  );
});

test("failed Tienda search preserves sanitized q/network/DOM diagnosis and still rejects wrong UI", async () => {
  const listeners = new Map();
  let searched = false;
  const target = "Fixture A",
    exclude = "Fixture B",
    query = "A";
  const locator = (visible, extra = {}) => ({
    first() {
      return this;
    },
    filter() {
      return this;
    },
    isVisible: async () => visible(),
    waitFor: async () => {},
    ...extra,
  });
  const url = "http://127.0.0.1:19182/store/agestyles/catalog?q=A&region_id=private-id";
  const page = {
    on: (name, fn) => listeners.set(name, fn),
    off: (name) => listeners.delete(name),
    evaluate: async () => false,
    url: () => "http://127.0.0.1:18081/",
    getByText: () => locator(() => true),
    getByPlaceholder: () =>
      locator(() => true, {
        inputValue: async () => (searched ? query : ""),
        fill: async () => {
          searched = true;
          listeners.get("request")({ url: () => url });
          listeners.get("response")({
            url: () => url,
            status: () => 200,
            ok: () => true,
            json: async () => ({ products: [{ id: "private-id", title: target }] }),
          });
        },
      }),
    screenshot: async () => {},
  };
  const scenario = {
    app: "tienda",
    origin: "http://127.0.0.1:18081",
    path: "/",
    interaction: { placeholder: "Buscar", query, target, exclude, consent: "none" },
  };
  await assert.rejects(
    compareInteraction(page, scenario, "cold-context", "no-preference", "/tmp", "fake", false, 10),
    (error) => {
      const d = profileFailureDiagnostic(error);
      assert.equal(d.code, "interaction-search");
      assert.deepEqual(d.evidence, {
        inputAfterFillMatches: true,
        inputAtFailureMatches: true,
        targetVisible: true,
        excludedVisible: true,
        catalogRequests: 1,
        matchingRequests: 1,
        matchingResponses: [
          {
            status: 200,
            bodyRead: true,
            productCount: 1,
            targetPresent: true,
            excludedPresent: false,
          },
        ],
      });
      assert.doesNotMatch(JSON.stringify(d), /private-id|http:|Fixture A|Fixture B/);
      return true;
    },
  );
  assert.equal(listeners.size, 0);
});

test("A/B incompatibility stops first profile and cannot create a falsely complete report", async () => {
  const output = await mkdtemp(join(tmpdir(), "ag349-fail-fast-"));
  let contexts = 0;
  const page = {
    goto: async () => ({ ok: () => true, status: () => 200 }),
    getByText: (text) => ({
      first() {
        return this;
      },
      filter() {
        return this;
      },
      waitFor: async () => {
        if (text === "Rechazar") throw new Error("private raw error");
      },
    }),
    evaluate: async (fn) =>
      fn.toString().includes("matchMedia") ? false : { viewportOverflowPx: 0 },
    url: () => "http://127.0.0.1:18081/",
    on: () => {},
    off: () => {},
    screenshot: async () => {},
  };
  const chromium = {
    launch: async () => ({
      version: () => "fake",
      close: async () => {},
      newContext: async () => {
        contexts++;
        return {
          route: async () => {},
          routeWebSocket: async () => {},
          addInitScript: async () => {},
          newPage: async () => page,
          newCDPSession: async () => ({
            on: () => {},
            off: () => {},
            send: async () => ({ metrics: [] }),
          }),
          close: async () => {},
        };
      },
    }),
  };
  try {
    const a = "a".repeat(40),
      b = "b".repeat(40);
    const config = {
      ...fixture,
      sha: a,
      fixtureRevision: "c".repeat(64),
      repeats: 10,
      comparison: {
        baselineSha: a,
        candidateSha: b,
        apiSha: b,
        variant: "baseline",
        scope: "tienda",
      },
      scenarios: [
        {
          ...fixture.scenarios[0],
          readyText: "Fixture A",
          interaction: {
            placeholder: "Buscar",
            query: "A",
            target: "Fixture A",
            exclude: "Fixture B",
            consent: "reject",
          },
        },
      ],
    };
    const report = await run(config, output, chromium);
    assert.equal(report.ok, false);
    assert.equal(contexts, 1);
    assert.equal(report.samples.length, 0);
    assert.equal(report.errors.length, 1);
    assert.equal(report.errors[0].code, "consent");
    assert.doesNotMatch(JSON.stringify(report), /private raw error/);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
