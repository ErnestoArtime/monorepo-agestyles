import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { run } from "./web-browser.mjs";
import {
  checkSellerProducts,
  recordBlocked,
  fulfillSyntheticReleaseMetadata,
  syntheticReleaseMetadata,
} from "./web-pilot-checks.mjs";

process.umask(0o077);
const root = process.env.AG315_WORK;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
const sha = process.env.GITHUB_SHA;
const repeats = Number(process.env.AG315_REPEATS || "1");
const comparison =
  process.env.AG339_COMPARE === "true"
    ? {
        baselineSha: process.env.AG339_BASELINE_SHA,
        candidateSha: process.env.AG339_CANDIDATE_SHA,
        apiSha: process.env.AG339_CANDIDATE_SHA,
        variant: process.env.AG339_VARIANT,
        scope: process.env.AG339_SCOPE || "both",
      }
    : null;
const comparisonInteractions = {
  tienda: {
    placeholder: "Buscar productos",
    query: "Wire Buckle",
    target: "Meridian Wire Buckle Clog",
    exclude: "Meridian Clog Slide",
    consent: "reject",
  },
  negocio: {
    placeholder: "Nombre, talla, color o SKU",
    query: "Apex Pool",
    target: "Apex Pool Slides",
    exclude: "Cityline Canvas High Top",
    consent: "none",
  },
};

assert(process.env.AGESTYLES_CI_DISPOSABLE === "true");
assert(root?.startsWith("/tmp/") || root?.startsWith("/home/runner/work/_temp/"));
assert(/^pk_[a-zA-Z0-9]+$/.test(key ?? ""));
assert(password?.length >= 12 && /^[0-9a-f]{40}$/.test(sha ?? ""));
assert(
  Number.isInteger(repeats) &&
    (comparison ? repeats >= 10 && repeats <= 30 : repeats >= 1 && repeats <= 5),
);
if (comparison) {
  assert(comparison.variant === "baseline" || comparison.variant === "candidate");
  assert(["both", "tienda", "negocio"].includes(comparison.scope));
  assert(
    sha === (comparison.variant === "baseline" ? comparison.baselineSha : comparison.candidateSha),
  );
}
const includeBuyer = !comparison || comparison.scope !== "negocio";
const includeSeller = !comparison || comparison.scope !== "tienda";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.AG_PLAYWRIGHT_MODULE);
const tienda = "http://127.0.0.1:18083";
const negocio = "http://127.0.0.1:18085";
const allowedOrigins = [
  tienda,
  negocio,
  "http://127.0.0.1:18084",
  "http://127.0.0.1:19182",
  "http://127.0.0.1:19183",
  "http://127.0.0.1:19188",
];

// Only known names from the same checked-out synthetic seed count as ready.
const seed = await readFile(join(root, "seed.ts"), "utf8");
const titles = [...seed.matchAll(/^\s{4}title: "([^"]+)",$/gm)].map((match) => match[1]);
assert(titles.length >= 10, "Unexpected seed titles");
if (comparison)
  for (const x of Object.values(comparisonInteractions))
    assert(
      titles.includes(x.target) && titles.includes(x.exclude),
      "Comparison fixture titles missing",
    );
const fixture = JSON.parse(await readFile(join(root, "fixture-manifest.json"), "utf8"));
assert(fixture.synthetic === true);
assert(fixture.photos >= 1 && fixture.sellers >= 1);

async function titleVisible(page, expectedTitle) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    for (const title of expectedTitle ? [expectedTitle] : titles) {
      if (await page.getByText(title, { exact: true }).first().isVisible()) {
        return title;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("No synthetic product was rendered");
}

async function restrict(context, syntheticMetadata = null) {
  const blocked = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (await fulfillSyntheticReleaseMetadata(route, syntheticMetadata !== null)) {
      syntheticMetadata.count++;
      return;
    }
    if (allowedOrigins.includes(url.origin) || ["data:", "blob:"].includes(url.protocol)) {
      await route.continue();
    } else {
      recordBlocked(blocked, url.href, "http", stage);
      await route.abort();
    }
  });
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket("**/*", (route) => {
      recordBlocked(blocked, route.url(), "websocket", stage);
      route.close();
    });
  }
  return blocked;
}

const visibleText = (page, value) =>
  page.getByText(value, { exact: true }).filter({ visible: true }).first();

async function waitForSeller(page) {
  // One membership can open automatically; if there is a selector, choose the actual seed
  // seller once and then wait for its authenticated dashboard, not merely a hidden selector.
  let selected = false;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (!selected && (await visibleText(page, "Elige una tienda").isVisible())) {
      await visibleText(page, "Sole Society").click({ timeout: 10000 });
      selected = true;
    }
    if (await visibleText(page, "Productos").isVisible()) {
      return selected ? "selected" : "automatic";
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Synthetic seller session did not initialize");
}

const responsePaths = new Set([
  "/negocio/auth/member/emailpass",
  "/negocio/vendor/sellers",
  "/negocio/vendor/sellers/select",
  "/negocio/vendor/members/me",
  "/negocio/vendor/products",
  "/admin-app/auth/user/emailpass",
  "/auth/customer/emailpass",
]);
const results = join(root, "results");
await mkdir(results, { recursive: true });
const browser = await chromium.launch({ headless: true });
let buyerTitle;
let sellerTitle;
let stage = "buyer-home";
const statePath = join(root, "seller-state.json");
const timeline = [];
const responses = [];
let sellerMode = null;
let loginPath = null;
let sellerBlocked = [];
const sellerProductEvidence = {};
const metadataFixtureHits = { count: 0 };
async function step(name, work) {
  stage = name;
  const started = performance.now();
  let ok = false;
  try {
    const value = await work();
    ok = true;
    return value;
  } finally {
    timeline.push({ stage: name, ok, durationMs: performance.now() - started });
  }
}
function recordResponse(url, method, status) {
  // Never retain headers, credentials, query, request/response bodies or unrecognized paths.
  const target = new URL(url);
  if (allowedOrigins.includes(target.origin) && responsePaths.has(target.pathname)) {
    responses.push({
      origin: target.origin,
      path: target.pathname,
      method,
      status,
      stage,
    });
  }
}
async function saveDiagnostic(ok, error = null) {
  const payload = {
    sha,
    synthetic: true,
    ok,
    stage,
    error,
    timeline,
    responses,
    sellerMode,
    loginPath,
    sellerProductEvidence,
    sellerBlocked,
    releaseMetadataFixture: {
      version: syntheticReleaseMetadata.version,
      hits: metadataFixtureHits.count,
    },
  };
  await writeFile(join(results, "setup-diagnostic.json"), JSON.stringify(payload, null, 2) + "\n");
  if (!ok) {
    await writeFile(
      join(results, "setup-failure.json"),
      JSON.stringify({ sha, stage, error, synthetic: true }) + "\n",
    );
  }
}

try {
  if (includeBuyer) {
    const buyerContext = await browser.newContext({
      viewport: { width: 360, height: 800 },
      colorScheme: "light",
      serviceWorkers: "block",
    });
    try {
      const blocked = await restrict(buyerContext);
      const page = await buyerContext.newPage();
      await step("buyer-home", async () => {
        const response = await page.goto(tienda, {
          waitUntil: "domcontentloaded",
        });
        assert(response?.ok());
        buyerTitle = await titleVisible(
          page,
          comparison ? comparisonInteractions.tienda.target : undefined,
        );
        assert.equal(new URL(page.url()).pathname, "/");
        assert.equal(blocked.length, 0, "Buyer requested external origins");
      });
    } finally {
      await buyerContext.close();
    }
  }
  if (includeSeller) {
    const businessContext = await browser.newContext({
      viewport: { width: 360, height: 800 },
      colorScheme: "light",
      serviceWorkers: "block",
    });
    try {
      const blocked = await restrict(businessContext, metadataFixtureHits);
      sellerBlocked = blocked;
      const page = await businessContext.newPage();
      page.on("response", (response) => {
        recordResponse(response.url(), response.request().method(), response.status());
      });
      page.on("requestfailed", (request) => recordResponse(request.url(), request.method(), null));

      await step("seller-entry-route", async () => {
        // AG-202 gives login its own path: / also resolves the first tab.
        const response = await page.goto(negocio + "/entrada", {
          waitUntil: "domcontentloaded",
        });
        assert(response?.ok());
        const actual = new URL(page.url());
        loginPath =
          actual.origin === negocio && ["/entrada", "/"].includes(actual.pathname)
            ? actual.pathname
            : "unexpected";
        assert.equal(loginPath, "/entrada", "Unexpected entry route");
      });

      const email = page
        .getByLabel("Correo del equipo", { exact: true })
        .filter({ visible: true })
        .first();
      const secret = page
        .getByLabel("Contraseña", { exact: true })
        .filter({ visible: true })
        .first();
      const submit = page
        .getByRole("button", { name: "Continuar", exact: true })
        .filter({ visible: true })
        .first();
      await step("seller-email-visible", () => email.waitFor({ state: "visible", timeout: 15000 }));
      await step("seller-password-visible", () =>
        secret.waitFor({ state: "visible", timeout: 15000 }),
      );
      await step("seller-submit-visible", () =>
        submit.waitFor({ state: "visible", timeout: 15000 }),
      );
      // Capture only the clean, logged-out screen before filling either field. No trace during login.
      await step("seller-entry-before-credentials", () =>
        page.screenshot({
          path: join(results, "seller-entry-before-credentials.png"),
        }),
      );
      await step("seller-fill-email", () => email.fill("seller@mercur.dev"));
      await step("seller-fill-password", () => secret.fill(password));
      await step("seller-submit", () => submit.click({ timeout: 15000 }));
      sellerMode = await step("seller-membership-and-dashboard", () => waitForSeller(page));
      sellerTitle = await checkSellerProducts({
        page,
        expectedOrigin: negocio,
        titleVisible: (page) =>
          titleVisible(page, comparison ? comparisonInteractions.negocio.target : undefined),
        step,
        blocked,
        evidence: sellerProductEvidence,
        capture: () => page.screenshot({ path: join(results, "seller-products-ready.png") }),
      });
      await step("seller-session-state", () => businessContext.storageState({ path: statePath }));
    } finally {
      await businessContext.close();
    }
  }
  await saveDiagnostic(true);
} catch (error) {
  await saveDiagnostic(false, error.name);
  throw new Error("Synthetic UI readiness failed at " + stage + "; no valid baseline");
} finally {
  await browser.close();
}

const configuration = {
  synthetic: true,
  sha,
  fixtureRevision: process.env.AG315_FIXTURE_SHA,
  repeats,
  allowedOrigins,
  syntheticReleaseMetadata: true,
  ...(comparison ? { comparison } : {}),
  scenarios: [
    {
      id: "tienda-inicio",
      app: "tienda",
      origin: tienda,
      path: "/",
      readyText: buyerTitle,
      ...(comparison ? { interaction: comparisonInteractions.tienda } : {}),
    },
    {
      id: "negocio-productos",
      app: "negocio",
      origin: negocio,
      path: "/products",
      readyText: sellerTitle,
      ...(comparison ? { interaction: comparisonInteractions.negocio } : {}),
      storageState: statePath,
    },
  ].filter((s) => (s.app === "tienda" ? includeBuyer : includeSeller)),
};
const report = await run(configuration, results, chromium);
assert(report.ok, "At least one scenario failed");
assert.equal(
  report.samples.length,
  comparison ? configuration.scenarios.length * 2 * 1 * 2 * 2 * repeats : 2 * 3 * 2 * 2 * repeats,
);
console.log("All synthetic web scenarios rendered:", report.samples.length);
