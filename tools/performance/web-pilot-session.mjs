import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { run } from "./web-browser.mjs";

const root = process.env.AG315_WORK;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
const sha = process.env.GITHUB_SHA;
const repeats = Number(process.env.AG315_REPEATS || "1");
assert(process.env.AGESTYLES_CI_DISPOSABLE === "true");
assert(
  root?.startsWith("/tmp/") || root?.startsWith("/home/runner/work/_temp/"),
);
assert(/^pk_[a-zA-Z0-9]+$/.test(key ?? ""));
assert(password?.length >= 12 && /^[0-9a-f]{40}$/.test(sha ?? ""));
assert(Number.isInteger(repeats) && repeats >= 1 && repeats <= 5);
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
const titles = [...seed.matchAll(/^\s{4}title: "([^"]+)",$/gm)].map(
  (match) => match[1],
);
assert(titles.length >= 10, "Unexpected seed titles");
const fixture = JSON.parse(
  await readFile(join(root, "fixture-manifest.json"), "utf8"),
);
assert(fixture.synthetic === true);
assert(fixture.photos >= 1 && fixture.sellers >= 1);

async function titleVisible(page) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    for (const title of titles) {
      if (await page.getByText(title, { exact: true }).first().isVisible()) {
        return title;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("No synthetic product was rendered");
}

async function restrict(context) {
  const blocked = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      allowedOrigins.includes(url.origin) ||
      ["data:", "blob:"].includes(url.protocol)
    ) {
      await route.continue();
    } else {
      blocked.push(url.origin);
      await route.abort();
    }
  });
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket("**/*", (route) => {
      blocked.push(new URL(route.url()).origin);
      route.close();
    });
  }
  return blocked;
}

async function waitForSeller(page) {
  // If this seed has just one membership the app selects it automatically.
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const chooseStore = page
      .getByText("Elige una tienda", { exact: true })
      .first();
    if (await chooseStore.isVisible()) {
      await page.getByText("Sole Society", { exact: true }).first().click();
      await chooseStore.waitFor({ state: "hidden", timeout: 30000 });
      return;
    }
    if (
      await page.getByText("Productos", { exact: true }).first().isVisible()
    ) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Synthetic seller session did not initialize");
}

const results = join(root, "results");
await mkdir(results, { recursive: true });
const browser = await chromium.launch({ headless: true });
let buyerTitle;
let sellerTitle;
let stage = "buyer-home";
const statePath = join(root, "seller-state.json");
try {
  const buyerContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
    colorScheme: "light",
    serviceWorkers: "block",
  });
  try {
    const blocked = await restrict(buyerContext);
    const page = await buyerContext.newPage();
    const response = await page.goto(tienda, { waitUntil: "domcontentloaded" });
    assert(response?.ok());
    buyerTitle = await titleVisible(page);
    assert.equal(new URL(page.url()).pathname, "/");
    assert.equal(blocked.length, 0, "Buyer requested external origins");
  } finally {
    await buyerContext.close();
  }

  stage = "seller-login";
  const businessContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
    colorScheme: "light",
    serviceWorkers: "block",
  });
  try {
    const blocked = await restrict(businessContext);
    const page = await businessContext.newPage();
    await page.goto(negocio, { waitUntil: "domcontentloaded" });
    await page
      .getByLabel("Correo del equipo", { exact: true })
      .fill("seller@mercur.dev");
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await waitForSeller(page);
    stage = "seller-products";
    const response = await page.goto(negocio + "/products", {
      waitUntil: "domcontentloaded",
    });
    assert(response?.ok());
    sellerTitle = await titleVisible(page);
    assert.equal(new URL(page.url()).pathname, "/products");
    assert.equal(blocked.length, 0, "Seller requested external origins");
    await businessContext.storageState({ path: statePath });
  } finally {
    await businessContext.close();
  }
} catch (error) {
  await writeFile(
    join(results, "setup-failure.json"),
    JSON.stringify({ sha, stage, error: error.name, synthetic: true }) + "\n",
  );
  throw new Error(
    "Synthetic UI readiness failed at " + stage + "; no valid baseline",
  );
} finally {
  await browser.close();
}

const configuration = {
  synthetic: true,
  sha,
  fixtureRevision: process.env.AG315_FIXTURE_SHA,
  repeats,
  allowedOrigins,
  scenarios: [
    {
      id: "tienda-inicio",
      app: "tienda",
      origin: tienda,
      path: "/",
      readyText: buyerTitle,
    },
    {
      id: "negocio-productos",
      app: "negocio",
      origin: negocio,
      path: "/products",
      readyText: sellerTitle,
      storageState: statePath,
    },
  ],
};
const report = await run(configuration, results, chromium);
assert(report.ok, "At least one scenario failed");
assert.equal(report.samples.length, 2 * 3 * 2 * 2 * repeats);
console.log("All synthetic web scenarios rendered:", report.samples.length);
