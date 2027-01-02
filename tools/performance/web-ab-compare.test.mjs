import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AB_WIDTHS,
  AB_MOTION,
  AB_MODES,
  AB_METRICS,
  compareFrontendReports,
  validateComparison,
} from "./web-ab-compare.mjs";
const a = "a".repeat(40),
  b = "b".repeat(40);
function fixture(variant, repeats = 10) {
  const scenarios = [
    {
      id: "tienda-home",
      app: "tienda",
      path: "/",
      readyText: "Fixture A",
      interaction: {
        placeholder: "Buscar",
        query: "A",
        target: "Fixture A",
        exclude: "Fixture B",
        consent: "reject",
      },
    },
    {
      id: "negocio-products",
      app: "negocio",
      path: "/products",
      readyText: "Fixture X",
      interaction: {
        placeholder: "Buscar",
        query: "X",
        target: "Fixture X",
        exclude: "Fixture Y",
        consent: "none",
      },
    },
  ];
  const samples = [];
  for (const s of scenarios)
    for (const viewport of AB_WIDTHS)
      for (const reducedMotion of AB_MOTION)
        for (const mode of AB_MODES)
          for (let attempt = 1; attempt <= repeats; attempt++) {
            const row = {
              scenario: s.id,
              app: s.app,
              viewport,
              colorScheme: "light",
              reducedMotion,
              mode,
              attempt,
              viewportOverflowPx: 0,
              reducedMotionVerified: true,
              interactionVerified: true,
              interactionPathVerified: true,
              postSearchOverflowPx: 0,
              consentState: s.app === "tienda" ? "rejected" : "not-applicable",
            };
            for (const metric of AB_METRICS) row[metric] = variant === "baseline" ? 100 : 75;
            samples.push(row);
          }
  return {
    schema: 2,
    synthetic: true,
    sha: variant === "baseline" ? a : b,
    fixtureRevision: "c".repeat(64),
    comparison: { baselineSha: a, candidateSha: b, apiSha: b, variant, scope: "both" },
    repeats,
    scenarios,
    browser: "pinned",
    node: "v24",
    os: { cpu: "same" },
    cachePolicy: "same",
    tracePolicy: "disabled",
    pacing: "3s between authenticated contexts, outside timings; preserve gateway limits",
    samples,
    errors: [],
    ok: true,
  };
}
test("complete frontend matrices compare only same identity and suppress small-sample p95", () => {
  const result = compareFrontendReports(fixture("baseline"), fixture("candidate"));
  assert.equal(result.groups.length, 16);
  assert.equal(result.groups[0].metrics.readyMs.medianDeltaPercent, -25);
  assert.equal(result.groups[0].metrics.readyMs.baseline.n, 10);
  assert.equal(result.groups[0].metrics.readyMs.baseline.p95, null);
  assert.match(result.scope, /frontend-only/);
  assert.equal(
    compareFrontendReports(fixture("baseline", 20), fixture("candidate", 20)).groups[0].metrics
      .readyMs.candidate.p95,
    75,
  );
});
test("comparison refuses mismatches and incomplete or duplicate samples", () => {
  for (const modify of [
    (x) => (x.fixtureRevision = "d".repeat(64)),
    (x) => (x.browser = "different"),
    (x) => (x.os = { cpu: "different" }),
    (x) => (x.comparison.apiSha = a),
    (x) => (x.scenarios[0].interaction.query = "other"),
    (x) => x.samples.pop(),
    (x) => (x.samples[1].attempt = x.samples[0].attempt),
    (x) => (x.samples[0].viewportOverflowPx = 1),
    (x) => (x.samples[0].consentState = "not-applicable"),
    (x) => (x.samples[0].interactionVerified = false),
    (x) => (x.samples[0].heapBytes = null),
    (x) => x.errors.push({ code: "egress" }),
  ]) {
    const candidate = fixture("candidate");
    modify(candidate);
    assert.throws(() => compareFrontendReports(fixture("baseline"), candidate));
  }
  assert.throws(() => validateComparison({ ...fixture("baseline"), repeats: 1 }));
});

test("scoped comparison includes only the chosen app and refuses cross-domain mixtures", () => {
  const scoped = (variant, scope) => {
    const r = fixture(variant);
    r.comparison.scope = scope;
    r.scenarios = r.scenarios.filter((x) => x.app === scope);
    r.samples = r.samples.filter((x) => x.app === scope);
    return r;
  };
  const r = compareFrontendReports(scoped("baseline", "negocio"), scoped("candidate", "negocio"));
  assert.equal(r.groups.length, 8);
  assert.ok(r.groups.every((x) => x.group.startsWith("negocio")));
  assert.throws(() =>
    compareFrontendReports(scoped("baseline", "tienda"), scoped("candidate", "negocio")),
  );
  assert.throws(() => {
    const r = fixture("baseline");
    r.comparison.scope = "negocio";
    validateComparison(r);
  });
});
