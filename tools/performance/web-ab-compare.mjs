import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const FIXTURE = /^[0-9a-f]{64}$/;
export const AB_WIDTHS = [360, 1440];
export const AB_MOTION = ["no-preference", "reduce"];
export const AB_MODES = ["cold-context", "warm-context"];
export const AB_METRICS = [
  "readyMs",
  "transferredBytesToReady",
  "requestsToReady",
  "heapBytes",
  "searchResultMs",
];

export function validateComparison(config) {
  const ab = config.comparison;
  if (!ab) return;
  if (
    config.synthetic !== true ||
    !SHA.test(ab.baselineSha) ||
    !SHA.test(ab.candidateSha) ||
    ab.baselineSha === ab.candidateSha ||
    ab.apiSha !== ab.candidateSha ||
    !["baseline", "candidate"].includes(ab.variant) ||
    !["both", "tienda", "negocio"].includes(ab.scope) ||
    config.sha !== (ab.variant === "baseline" ? ab.baselineSha : ab.candidateSha) ||
    !FIXTURE.test(config.fixtureRevision) ||
    !Number.isInteger(config.repeats) ||
    config.repeats < 10 ||
    config.repeats > 30
  ) {
    throw new Error("Invalid frontend comparison identity");
  }
  const scenarios = config.scenarios;
  const expectedApps = ab.scope === "both" ? ["tienda", "negocio"] : [ab.scope];
  if (
    !Array.isArray(scenarios) ||
    scenarios.length !== expectedApps.length ||
    !expectedApps.every((app) => scenarios.filter((s) => s.app === app).length === 1) ||
    !scenarios.every((s) => {
      const x = s.interaction;
      return (
        x &&
        ["tienda", "negocio"].includes(s.app) &&
        typeof x.placeholder === "string" &&
        typeof x.query === "string" &&
        typeof x.target === "string" &&
        typeof x.exclude === "string" &&
        x.query.length > 0 &&
        x.target !== x.exclude &&
        x.target === s.readyText &&
        x.consent === (s.app === "tienda" ? "reject" : "none")
      );
    })
  ) {
    throw new Error("Frontend comparison requires matching catalog search scenarios");
  }
}

function requireMatch(a, b, label) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error("Noncomparable " + label);
  }
}

function key(row) {
  return [row.scenario, row.viewport, row.colorScheme, row.reducedMotion, row.mode].join("/");
}

function stats(values) {
  if (values.some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error("Missing or invalid measurement");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.ceil((n - 1) / 2)]) / 2;
  return {
    n,
    median,
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null,
    min: sorted[0],
    max: sorted.at(-1),
  };
}

function groupRows(report) {
  const expected = new Map();
  for (const scenario of report.scenarios) {
    for (const viewport of AB_WIDTHS) {
      for (const reducedMotion of AB_MOTION) {
        for (const mode of AB_MODES) {
          expected.set(
            key({ scenario: scenario.id, viewport, colorScheme: "light", reducedMotion, mode }),
            [],
          );
        }
      }
    }
  }
  if (!Array.isArray(report.samples)) throw new Error("Missing samples");
  for (const row of report.samples) {
    const group = expected.get(key(row));
    if (!group || group.some((prev) => prev.attempt === row.attempt)) {
      throw new Error("Unexpected or duplicate comparison sample");
    }
    if (
      row.viewportOverflowPx !== 0 ||
      row.reducedMotionVerified !== true ||
      row.interactionVerified !== true ||
      row.interactionPathVerified !== true ||
      row.postSearchOverflowPx !== 0
    ) {
      throw new Error("Comparison UX verification failed");
    }
    if (row.consentState !== (row.app === "tienda" ? "rejected" : "not-applicable")) {
      throw new Error("Noncomparable consent state");
    }
    const expectedApp = report.scenarios.find((s) => s.id === row.scenario)?.app;
    if (
      row.app !== expectedApp ||
      !Number.isInteger(row.attempt) ||
      row.attempt < 1 ||
      row.attempt > report.repeats
    ) {
      throw new Error("Invalid attempt or scenario identity");
    }
    group.push(row);
  }
  if ([...expected.values()].some((rows) => rows.length !== report.repeats)) {
    throw new Error("Incomplete comparison matrix");
  }
  return expected;
}

export function compareFrontendReports(baseline, candidate) {
  for (const [report, variant] of [
    [baseline, "baseline"],
    [candidate, "candidate"],
  ]) {
    validateComparison(report);
    if (
      report.schema !== 2 ||
      report.comparison?.variant !== variant ||
      report.ok !== true ||
      report.errors?.length !== 0
    ) {
      throw new Error("Invalid or failed comparison report");
    }
  }
  const comparisonIdentity = ({ baselineSha, candidateSha, apiSha, scope }) => ({
    baselineSha,
    candidateSha,
    apiSha,
    scope,
  });
  const a = comparisonIdentity(baseline.comparison);
  const b = comparisonIdentity(candidate.comparison);
  requireMatch(a, b, "revisions");
  requireMatch(baseline.fixtureRevision, candidate.fixtureRevision, "fixture");
  requireMatch(baseline.browser, candidate.browser, "browser");
  requireMatch(baseline.node, candidate.node, "node");
  requireMatch(baseline.os, candidate.os, "runner");
  requireMatch(baseline.cachePolicy, candidate.cachePolicy, "cache policy");
  requireMatch(baseline.tracePolicy, candidate.tracePolicy, "trace policy");
  requireMatch(baseline.pacing, candidate.pacing, "pacing");
  if (
    baseline.pacing !==
    "3s between authenticated contexts, outside timings; preserve gateway limits"
  )
    throw new Error("Missing comparison pacing");
  requireMatch(baseline.scenarios, candidate.scenarios, "scenario identities");
  requireMatch(baseline.repeats, candidate.repeats, "sample count");
  const before = groupRows(baseline);
  const after = groupRows(candidate);
  const groups = [];
  for (const [group, rows] of before) {
    const result = { group, metrics: {} };
    for (const metric of AB_METRICS) {
      const oldStats = stats(rows.map((x) => x[metric]));
      const newStats = stats(after.get(group).map((x) => x[metric]));
      result.metrics[metric] = {
        baseline: oldStats,
        candidate: newStats,
        medianDeltaPercent:
          oldStats.median > 0
            ? ((newStats.median - oldStats.median) / oldStats.median) * 100
            : null,
      };
    }
    groups.push(result);
  }
  return {
    schema: 1,
    synthetic: true,
    scope: "frontend-only; both clients use the same candidate lab API",
    comparison: a,
    fixtureRevision: baseline.fixtureRevision,
    browser: baseline.browser,
    node: baseline.node,
    os: baseline.os,
    repeats: baseline.repeats,
    p95Policy: baseline.repeats >= 20 ? "reported" : "omitted below 20 repetitions",
    cachePolicy: baseline.cachePolicy,
    notes: [
      "JS heap only, not total memory or a leak proof",
      "Transfer bytes to ready only",
      "Search result latency includes debounce and 100ms stability check",
      "Do not aggregate across viewports, motion modes or context modes",
    ],
    groups,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [baselinePath, candidatePath, output] = process.argv.slice(2);
  if (!baselinePath || !candidatePath || !output)
    throw new Error("Usage: node web-ab-compare.mjs baseline.json candidate.json comparison.json");
  const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
  const candidate = JSON.parse(await readFile(candidatePath, "utf8"));
  const result = compareFrontendReports(baseline, candidate);
  await writeFile(output, JSON.stringify(result, null, 2) + "\n");
}
