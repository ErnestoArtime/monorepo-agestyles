import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { cpus, totalmem, platform, release } from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  fulfillSyntheticReleaseMetadata,
  syntheticReleaseMetadata,
  recordBlocked,
} from "./web-pilot-checks.mjs";

export function localOrigin(value) {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Only explicit HTTP loopback origins are allowed");
  }
  return url.origin;
}

export function validateConfig(config) {
  if (config.synthetic !== true || !/^[0-9a-f]{40}$/.test(config.sha)) {
    throw new Error("Synthetic data and full checkout SHA are required");
  }
  if (!config.fixtureRevision || typeof config.fixtureRevision !== "string") {
    throw new Error("Record the fixture revision");
  }
  if (!Number.isInteger(config.repeats) || config.repeats < 1 || config.repeats > 30) {
    throw new Error("repeats must be 1..30");
  }
  if (config.syntheticReleaseMetadata !== undefined && config.syntheticReleaseMetadata !== true) {
    throw new Error("Release metadata fixture requires explicit true");
  }
  const origins = new Set((config.allowedOrigins ?? []).map(localOrigin));
  if (!Array.isArray(config.scenarios) || !config.scenarios.length) {
    throw new Error("At least one explicit scenario is required");
  }
  const ids = new Set();
  for (const scenario of config.scenarios) {
    if (!/^[a-z0-9-]+$/.test(scenario.id) || ids.has(scenario.id)) {
      throw new Error("Invalid or duplicate scenario id");
    }
    ids.add(scenario.id);
    if (!["tienda", "negocio"].includes(scenario.app)) throw new Error("Unknown app");
    if (!/^\/(?!\/)/.test(scenario.path) || !scenario.readyText?.trim()) {
      throw new Error("A local path and nonempty readyText are required");
    }
    const origin = localOrigin(scenario.origin);
    if (new URL(scenario.path, origin).origin !== origin) throw new Error("Nonlocal route");
    origins.add(origin);
  }
  return origins;
}

export function summarize(values) {
  if (!values.length || values.some((v) => !Number.isFinite(v))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: sorted[Math.floor((sorted.length - 1) / 2)],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    min: sorted[0],
    max: sorted.at(-1),
  };
}

export const profiles = [
  { width: 360, height: 800, touch: true },
  { width: 768, height: 1024, touch: true },
  { width: 1440, height: 900, touch: false },
];

class ProfileFailure extends Error {
  constructor(code, evidence = {}) {
    super(code);
    this.code = code;
    this.evidence = evidence;
  }
}

/** Do not emit original errors: browser exceptions may contain URLs, headers or credentials. */
export function profileFailureDiagnostic(error) {
  if (error instanceof ProfileFailure) {
    return { code: error.code, evidence: error.evidence };
  }
  return { code: "profile-setup", evidence: {} };
}

export async function navigation(page, cdp, scenario, dir, label, capture) {
  const requested = new URL(scenario.path, scenario.origin);
  const start = performance.now();
  let transferred = 0;
  let requests = 0;
  let phase = "navigation-request";
  const evidence = {};
  const onRequest = () => {
    requests++;
  };
  const onFinished = (event) => {
    transferred += event.encodedDataLength;
  };
  cdp.on("Network.requestWillBeSent", onRequest);
  cdp.on("Network.loadingFinished", onFinished);
  try {
    const response = await page.goto(requested.href, {
      waitUntil: "domcontentloaded",
    });
    const status = response?.status();
    evidence.status = Number.isInteger(status) ? status : null;
    phase = "navigation-status";
    if (!response?.ok()) throw new ProfileFailure(phase, evidence);
    phase = "seed-title";
    evidence.seedTitleVisible = false;
    await page.getByText(scenario.readyText, { exact: true }).first().waitFor({
      state: "visible",
      timeout: 30000,
    });
    evidence.seedTitleVisible = true;
    const readyMs = performance.now() - start;
    phase = "route";
    const final = new URL(page.url());
    evidence.expectedOrigin = final.origin === requested.origin;
    evidence.expectedPath = final.pathname === requested.pathname;
    if (!evidence.expectedOrigin || !evidence.expectedPath) {
      throw new ProfileFailure(phase, evidence);
    }
    phase = "measurement";
    const browser = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0];
      return {
        domContentLoadedMs: navigation?.domContentLoadedEventEnd || null,
        responseStartMs: navigation?.responseStart ?? null,
        viewportOverflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        lcpObservedMs: globalThis.__agestylesLcp ?? null,
      };
    });
    const metric = (await cdp.send("Performance.getMetrics")).metrics;
    const heapBytes = metric.find((item) => item.name === "JSHeapUsedSize")?.value ?? null;
    // Snapshot taken immediately after the expected visible UI, not after an arbitrary sleep.
    const row = {
      readyMs,
      transferredBytesToReady: transferred,
      requestsToReady: requests,
      heapBytes,
      ...browser,
    };
    phase = "capture";
    if (capture) await page.screenshot({ path: join(dir, label + ".png") });
    return row;
  } catch (error) {
    if (error instanceof ProfileFailure) throw error;
    throw new ProfileFailure(phase, evidence);
  } finally {
    cdp.off("Network.requestWillBeSent", onRequest);
    cdp.off("Network.loadingFinished", onFinished);
  }
}

/** Observe only the fixed synthetic catalog endpoint. Never persist raw URLs, IDs or response bodies. */
function observeCatalogSearch(page, scenario) {
  const evidence = { catalogRequests: 0, matchingRequests: 0, matchingResponses: [] };
  const responses = [];
  const classify = (raw) => {
    try {
      const url = new URL(raw);
      if (url.origin !== "http://127.0.0.1:19182" || url.pathname !== "/store/agestyles/catalog")
        return null;
      return url.searchParams.get("q") === scenario.interaction.query;
    } catch {
      return null;
    }
  };
  const onRequest = (request) => {
    const matched = classify(request.url());
    if (matched !== null) evidence.catalogRequests++;
    if (matched === true) evidence.matchingRequests++;
  };
  const onResponse = (response) => {
    if (classify(response.url()) === true && responses.length < 10) responses.push(response);
  };
  if (scenario.app === "tienda") {
    page.on("request", onRequest);
    page.on("response", onResponse);
  }
  return {
    detach() {
      if (scenario.app === "tienda") {
        page.off("request", onRequest);
        page.off("response", onResponse);
      }
    },
    async diagnostic() {
      for (const response of responses) {
        const status = response.status();
        const row = { status: Number.isInteger(status) ? status : null, bodyRead: false };
        if (response.ok()) {
          try {
            // Read bounded synthetic response only after failure, outside all measurement timing.
            const data = await Promise.race([
              response.json(),
              new Promise((resolve) => setTimeout(() => resolve(null), 500)),
            ]);
            const products = data?.products;
            if (Array.isArray(products) && products.length <= 100) {
              row.bodyRead = true;
              row.productCount = products.length;
              row.targetPresent = products.some((p) => p?.title === scenario.interaction.target);
              row.excludedPresent = products.some((p) => p?.title === scenario.interaction.exclude);
            }
          } catch {
            /* No raw response/error retained. */
          }
        }
        evidence.matchingResponses.push(row);
      }
      return evidence;
    },
  };
}

/** Read-only frontend search, same fixed result and excluded item in both revisions. */
export async function compareInteraction(
  page,
  scenario,
  mode,
  reducedMotion,
  output,
  label,
  capture,
  timeoutMs = 30000,
) {
  const x = scenario.interaction;
  const expectedReduced = reducedMotion === "reduce";
  if (
    (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) !==
    expectedReduced
  ) {
    throw new ProfileFailure("reduced-motion");
  }
  let consentState = "not-applicable";
  if (x.consent === "reject") {
    const reject = page.getByText("Rechazar", { exact: true }).filter({ visible: true }).first();
    try {
      if (mode === "cold-context") {
        await reject.waitFor({ state: "visible", timeout: 10000 });
        await reject.click({ timeout: 10000 });
        await reject.waitFor({ state: "hidden", timeout: 10000 });
      } else if (await reject.isVisible()) {
        throw new Error("Consent not retained");
      }
    } catch {
      throw new ProfileFailure("consent");
    }
    consentState = "rejected";
  }
  const search = page
    .getByPlaceholder(x.placeholder, { exact: true })
    .filter({ visible: true })
    .first();
  const target = page.getByText(x.target, { exact: true }).filter({ visible: true }).first();
  const exclude = page.getByText(x.exclude, { exact: true }).filter({ visible: true }).first();
  try {
    await search.waitFor({ state: "visible", timeout: 10000 });
    await target.waitFor({ state: "visible", timeout: 10000 });
    await exclude.waitFor({ state: "visible", timeout: 10000 });
  } catch {
    throw new ProfileFailure("interaction-precondition");
  }
  if (capture) await page.screenshot({ path: join(output, label + "-consented.png") });
  const observer = observeCatalogSearch(page, scenario);
  let inputAfterFillMatches = null;
  const started = performance.now();
  try {
    await search.fill(x.query, { timeout: 10000 });
    if (scenario.app === "tienda") {
      try {
        inputAfterFillMatches = (await search.inputValue({ timeout: 1000 })) === x.query;
      } catch {
        /* Unknown, retain null. */
      }
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await target.isVisible()) && !(await exclude.isVisible())) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if ((await target.isVisible()) && !(await exclude.isVisible())) {
          const searchResultMs = performance.now() - started;
          const expected = new URL(scenario.path, scenario.origin);
          const final = new URL(page.url());
          if (final.origin !== expected.origin || final.pathname !== expected.pathname)
            throw new ProfileFailure("interaction-route");
          const postSearchOverflowPx = await page.evaluate(() =>
            Math.max(0, document.documentElement.scrollWidth - innerWidth),
          );
          if (postSearchOverflowPx !== 0) throw new ProfileFailure("interaction-overflow");
          if (capture) await page.screenshot({ path: join(output, label + "-search.png") });
          return {
            searchResultMs,
            interactionVerified: true,
            interactionPathVerified: true,
            postSearchOverflowPx,
            reducedMotionVerified: true,
            consentState,
          };
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new ProfileFailure("interaction-search");
  } catch (error) {
    if (error instanceof ProfileFailure && error.code !== "interaction-search") throw error;
    const diagnostic = {
      inputAfterFillMatches,
      inputAtFailureMatches: null,
      targetVisible: null,
      excludedVisible: null,
      ...(await observer.diagnostic()),
    };
    try {
      diagnostic.inputAtFailureMatches = (await search.inputValue({ timeout: 1000 })) === x.query;
    } catch {
      /* unknown */
    }
    try {
      diagnostic.targetVisible = await target.isVisible();
    } catch {
      /* unknown */
    }
    try {
      diagnostic.excludedVisible = await exclude.isVisible();
    } catch {
      /* unknown */
    }
    if (capture)
      await page
        .screenshot({ path: join(output, label + "-search-incompatible.png") })
        .catch(() => undefined);
    throw new ProfileFailure("interaction-search", diagnostic);
  } finally {
    observer.detach();
  }
}

export async function run(config, output, chromium) {
  const origins = validateConfig(config);
  const ab = config.comparison ? await import("./web-ab-compare.mjs") : null;
  ab?.validateComparison(config);
  const chosenProfiles = ab
    ? profiles.filter((profile) => ab.AB_WIDTHS.includes(profile.width))
    : profiles;
  const colorSchemes = ab ? ["light"] : ["light", "dark"];
  const motionModes = ab ? ab.AB_MOTION : ["no-preference"];
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.AG_CHROMIUM_PATH ? { executablePath: process.env.AG_CHROMIUM_PATH } : {}),
  });
  const report = {
    schema: ab ? 2 : 1,
    sha: config.sha,
    ...(ab
      ? {
          comparison: config.comparison,
          pacing: "3s between authenticated contexts, outside timings; preserve gateway limits",
          scenarios: config.scenarios.map(({ id, app, origin, path, readyText, interaction }) => ({
            id,
            app,
            origin,
            path,
            readyText,
            interaction,
          })),
        }
      : {}),
    fixtureRevision: config.fixtureRevision,
    synthetic: true,
    browser: browser.version(),
    node: process.version,
    os: {
      platform: platform(),
      release: release(),
      cpu: cpus()[0]?.model,
      cores: cpus().length,
      memoryBytes: totalmem(),
    },
    startedAt: new Date().toISOString(),
    cachePolicy:
      "Playwright routing disables HTTP cache; warm means same browser context, not warm HTTP cache",
    tracePolicy:
      "Raw Playwright tracing disabled for all profiles; sanitized metrics and screenshots only",
    repeats: config.repeats,
    releaseMetadataFixture:
      config.syntheticReleaseMetadata === true
        ? { version: syntheticReleaseMetadata.version, hits: 0 }
        : null,
    samples: [],
    errors: [],
  };
  try {
    matrix: for (const scenario of config.scenarios) {
      for (const profile of chosenProfiles) {
        for (const colorScheme of colorSchemes) {
          for (const reducedMotion of motionModes) {
            for (let attempt = 0; attempt < config.repeats; attempt++) {
              const label = [
                scenario.id,
                profile.width,
                colorScheme,
                ...(ab ? [reducedMotion] : []),
                attempt + 1,
              ].join("-");
              const context = await browser.newContext({
                viewport: { width: profile.width, height: profile.height },
                hasTouch: profile.touch,
                deviceScaleFactor: 1,
                colorScheme,
                reducedMotion,
                serviceWorkers: "block",
                ...(scenario.storageState ? { storageState: scenario.storageState } : {}),
              });
              const blocked = [];
              let pageErrors = 0;
              let mode = null;
              try {
                await context.route("**/*", async (route) => {
                  const url = new URL(route.request().url());
                  if (
                    await fulfillSyntheticReleaseMetadata(
                      route,
                      scenario.app === "negocio" && config.syntheticReleaseMetadata === true,
                    )
                  ) {
                    report.releaseMetadataFixture.hits++;
                    return;
                  }
                  if (origins.has(url.origin) || ["data:", "blob:"].includes(url.protocol)) {
                    await route.continue();
                  } else {
                    recordBlocked(blocked, url.href, "http", mode ?? "profile-setup");
                    await route.abort();
                  }
                });
                if (typeof context.routeWebSocket === "function") {
                  await context.routeWebSocket("**/*", (route) => {
                    const url = new URL(route.url());
                    recordBlocked(blocked, url.href, "websocket", mode ?? "profile-setup");
                    route.close();
                  });
                }
                await context.addInitScript(() => {
                  try {
                    new PerformanceObserver((list) => {
                      for (const entry of list.getEntries())
                        globalThis.__agestylesLcp = entry.startTime;
                    }).observe({
                      type: "largest-contentful-paint",
                      buffered: true,
                    });
                  } catch {
                    /* unsupported browser: report null */
                  }
                });
                const page = await context.newPage();
                page.on("pageerror", () => pageErrors++);
                const cdp = await context.newCDPSession(page);
                await cdp.send("Network.enable");
                await cdp.send("Performance.enable");
                for (const currentMode of ["cold-context", "warm-context"]) {
                  mode = currentMode;
                  const sample = await navigation(
                    page,
                    cdp,
                    scenario,
                    output,
                    label + "-" + mode,
                    attempt === 0,
                  );
                  report.samples.push({
                    scenario: scenario.id,
                    app: scenario.app,
                    viewport: profile.width,
                    colorScheme,
                    mode,
                    attempt: attempt + 1,
                    reducedMotion,
                    ...sample,
                    ...(ab
                      ? await compareInteraction(
                          page,
                          scenario,
                          mode,
                          reducedMotion,
                          output,
                          label + "-" + mode,
                          attempt === 0,
                        )
                      : {}),
                  });
                }
                if (blocked.length) throw new ProfileFailure("egress");
                if (pageErrors) throw new ProfileFailure("page-error");
              } catch (error) {
                report.errors.push({
                  label,
                  mode,
                  ...profileFailureDiagnostic(error),
                  blocked,
                  pageErrorCount: pageErrors,
                });
                // A single incompatible comparison profile invalidates A/B. Preserve diagnostic and stop.
                if (ab) break matrix;
              } finally {
                await context.close();
              }
              // Pace repeated authenticated reads rather than relax the existing per-session limit.
              if (ab && scenario.app === "negocio")
                await new Promise((resolve) => setTimeout(resolve, 3000));
            }
          }
        }
      }
    }
  } finally {
    await browser.close();
    report.finishedAt = new Date().toISOString();
    report.summary = [];
    const groups = Map.groupBy(report.samples, (row) =>
      [
        row.scenario,
        row.viewport,
        row.colorScheme,
        ...(ab ? [row.reducedMotion] : []),
        row.mode,
      ].join("/"),
    );
    const summarizeForReport = (values) => {
      const out = summarize(values);
      if (ab && out && out.count < 20) out.p95 = null;
      return out;
    };
    for (const [group, rows] of groups) {
      report.summary.push({
        group,
        readyMs: summarizeForReport(rows.map((row) => row.readyMs)),
        transferredBytesToReady: summarizeForReport(rows.map((row) => row.transferredBytesToReady)),
        heapBytes: summarizeForReport(rows.map((row) => row.heapBytes)),
        ...(ab
          ? { searchResultMs: summarizeForReport(rows.map((row) => row.searchResultMs)) }
          : {}),
      });
    }
    report.ok = report.errors.length === 0;
    await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [configPath, output] = process.argv.slice(2);
  if (!configPath || !output) throw new Error("Usage: node web-browser.mjs config.json output-dir");
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.AG_PLAYWRIGHT_MODULE || "playwright");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const report = await run(config, resolve(output), chromium);
  if (!report.ok) process.exitCode = 1;
}
