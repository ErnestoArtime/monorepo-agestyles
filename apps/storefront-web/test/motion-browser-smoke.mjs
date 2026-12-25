// AG-159: optional Chromium smoke for the actual Next storefront, backed only by local fixtures.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const toolDir = process.env.AG_MOTION_PLAYWRIGHT_DIR;
assert.ok(toolDir, "Set AG_MOTION_PLAYWRIGHT_DIR to a temporary Playwright installation.");
const { chromium } = createRequire(join(toolDir, "package.json"))("playwright");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const title = "Producto sintético AG-159";
const writes = [];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    writes.push(req.method + " " + url.pathname);
    res.writeHead(405).end();
    return;
  }
  if (url.pathname.startsWith("/motion-photo-")) {
    const color = url.pathname.includes("2.svg") ? "#095f90" : "#ba9f78";
    res.writeHead(200, { "content-type": "image/svg+xml" });
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="' +
        color +
        '"/></svg>',
    );
    return;
  }
  const address = server.address();
  const api = "http://127.0.0.1:" + address.port;
  const photos = [api + "/motion-photo-1.svg", api + "/motion-photo-2.svg"];
  const category = {
    id: "pc_motion",
    name: "Prueba de movimiento",
    handle: "prueba-movimiento",
    rank: 0,
    products: [{ id: "prod_motion" }],
  };
  const product = {
    id: "prod_motion",
    title,
    handle: "producto-sintetico-ag159",
    description: "Datos completamente ficticios.",
    thumbnail: photos[0],
    images: photos.map((url, index) => ({ id: "img_" + index, url })),
    categories: [category],
    variants: [
      {
        id: "variant_motion",
        title: "Variante única",
        calculated_price: { calculated_amount: 12, currency_code: "usd" },
      },
    ],
  };
  const records = {
    "/store/regions": {
      regions: [{ id: "reg_motion", name: "Prueba", currency_code: "usd" }],
      count: 1,
    },
    "/store/product-categories": {
      product_categories: [category],
      count: 1,
      limit: 100,
      offset: 0,
    },
    "/store/products": { products: [product], count: 1, limit: 48, offset: 0 },
    "/store/offers": { offers: [], count: 0, limit: 100, offset: 0 },
    "/store/sellers": { sellers: [], count: 0, limit: 100, offset: 0 },
    "/store/agestyles/maintenance": { maintenance: { enabled: false } },
    "/store/agestyles/exchange-rate": { rate: null },
    "/store/agestyles/catalog": {
      products: [{ id: product.id }],
      count: 1,
      facets: { specifications: [] },
    },
  };
  if (!(url.pathname in records)) {
    res
      .writeHead(404, { "content-type": "application/json" })
      .end('{"message":"Synthetic fixture: not implemented"}');
    return;
  }
  res
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify(records[url.pathname]));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const api = "http://127.0.0.1:" + server.address().port;
const frontendPort = 13099;
const baseUrl = "http://127.0.0.1:" + frontendPort;
const env = {
  ...process.env,
  MEDUSA_BACKEND_URL: api,
  MEDUSA_PUBLISHABLE_API_KEY: "pk_motion_fixture",
  SITE_URL: baseUrl,
  BUYER_APP_URL: baseUrl,
  NEXT_TELEMETRY_DISABLED: "1",
};
let frontend;
let browser;

function run(args) {
  return spawn("pnpm", args, { cwd: root, env, stdio: "inherit", detached: true });
}
function stop(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill();
  }
}
async function waitReady() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (frontend.exitCode !== null) throw new Error("Storefront exited before becoming ready");
    try {
      const res = await fetch(baseUrl + "/healthz");
      if (res.ok) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("Local storefront did not become ready");
}

async function smoke(mode, viewport) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: mode === "reduced" ? "reduce" : "no-preference",
    serviceWorkers: "block",
  });
  try {
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith(baseUrl + "/") || url.startsWith(api + "/") || url.startsWith("data:")) {
        await route.continue();
      } else {
        await route.abort();
      }
    });
    await context.addInitScript(
      ({ mode }) => {
        const original = Document.prototype.startViewTransition;
        window.agMotionSmoke = {
          supported: typeof original === "function",
          calls: 0,
          ready: 0,
          errors: [],
        };
        if (mode === "unsupported") {
          Object.defineProperty(document, "startViewTransition", { value: undefined });
        } else if (original) {
          Document.prototype.startViewTransition = function (...args) {
            window.agMotionSmoke.calls += 1;
            const result = original.apply(this, args);
            result.ready.then(
              () => {
                window.agMotionSmoke.ready += 1;
              },
              (error) => {
                window.agMotionSmoke.errors.push(String(error));
              },
            );
            return result;
          };
        }
      },
      { mode },
    );
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(baseUrl + "/?q=producto-sintetico", { waitUntil: "domcontentloaded" });
    const card = page.locator("article.product-card").first();
    await card.waitFor({ state: "visible", timeout: 30000 });
    const reject = page.getByRole("button", { name: "Rechazar", exact: true });
    // A fresh browser shows this only on the client after mount. Do not click SSR-only controls.
    await reject.waitFor({ state: "visible" });
    await reject.click();
    const next = card.getByRole("button", { name: "Foto siguiente: " + title, exact: true });
    await next.click();
    try {
      await page.waitForFunction(() => {
        const rail = document.querySelector(".product-card .product-media-rail");
        const active = rail?.querySelector('[aria-hidden="false"]');
        return (
          rail && rail.scrollLeft > 0 && active?.getAttribute("aria-label")?.endsWith("Foto 2 de 2")
        );
      });
    } catch (error) {
      console.log(
        "Gallery diagnostics:",
        await card.evaluate((element) => {
          const rail = element.querySelector(".product-media-rail");
          return {
            clientWidth: rail?.clientWidth,
            scrollWidth: rail?.scrollWidth,
            scrollLeft: rail?.scrollLeft,
            active: rail?.querySelector('[aria-hidden="false"]')?.getAttribute("aria-label"),
            nextDisabled: element
              .querySelector(".product-media-next")
              ?.getAttribute("aria-disabled"),
          };
        }),
        pageErrors,
      );
      throw error;
    }
    const slide = card.getByRole("link", {
      name: "Vista rápida de " + title + ". Foto 2 de 2",
      exact: true,
    });
    await slide.waitFor({ state: "visible" });
    await slide.locator("img").evaluate((image) => image.decode());
    // Wait for a quiet rail, not just an active index: smooth scrolling can keep emitting
    // events after the second photo becomes active, and the app correctly rejects stray taps.
    await card.locator(".product-media-rail").evaluate(
      (rail) =>
        new Promise((resolve) => {
          let timer;
          const quiet = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
              rail.removeEventListener("scroll", quiet);
              resolve();
            }, 260);
          };
          rail.addEventListener("scroll", quiet);
          quiet();
        }),
    );
    await page.evaluate(() => {
      document.addEventListener(
        "click",
        (event) => {
          if (!event.target?.closest?.(".product-media-slide")) return;
          setTimeout(() => {
            window.agMotionSmoke.lastClick = {
              detail: event.detail,
              prevented: event.defaultPrevented,
              target: event.target.tagName,
            };
          }, 0);
        },
        { capture: true, once: true },
      );
    });
    await slide.click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    try {
      await dialog.waitFor({ state: "visible" });
    } catch (error) {
      console.log(
        "Dialog diagnostics:",
        await page.evaluate(() => ({
          url: location.href,
          transition: window.agMotionSmoke,
          online: navigator.onLine,
          overlay: document.querySelector(".overlay")?.innerText,
          activeSlide: document
            .querySelector('.product-media-slide[aria-hidden="false"]')
            ?.getAttribute("aria-label"),
          focused: document.activeElement?.getAttribute("aria-label"),
        })),
        pageErrors,
      );
      throw error;
    }
    await dialog.getByRole("button", { name: "Ver foto 2 de 2", exact: true }).waitFor();
    const second = dialog.getByRole("button", { name: "Ver foto 2 de 2", exact: true });
    assert.equal(await second.getAttribute("aria-pressed"), "true");
    assert.equal(
      await dialog.locator(".gallery-main img").getAttribute("src"),
      api + "/motion-photo-2.svg",
    );
    const measurement = await page.evaluate(() => ({
      supported: window.agMotionSmoke.supported,
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      overlayBlur: getComputedStyle(document.querySelector(".overlay")).backdropFilter,
      overlayDuration: getComputedStyle(document.querySelector(".overlay")).animationDuration,
    }));
    assert.equal(measurement.reduced, mode === "reduced");
    if (mode === "shared") {
      assert.ok(measurement.supported, "Test browser must provide View Transitions.");
      await page.waitForFunction(
        () => window.agMotionSmoke.ready === 1 || window.agMotionSmoke.errors.length > 0,
      );
      const state = await page.evaluate(() => window.agMotionSmoke);
      assert.deepEqual(state.errors, []);
      assert.equal(state.calls, 1);
      assert.equal(state.ready, 1);
      assert.equal(measurement.overlayBlur, "blur(4px)");
    } else {
      assert.equal(await page.evaluate(() => window.agMotionSmoke.calls), 0);
      if (mode === "reduced") {
        assert.equal(measurement.overlayBlur, "none");
        assert.equal(measurement.overlayDuration, "0s");
      }
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await slide.evaluate((link) => document.activeElement === link), true);
    assert.equal(
      await slide.locator("img").evaluate((image) => image.style.viewTransitionName),
      "",
    );
    console.log("PASS: " + mode + " " + viewport.width + " px, exact photo, dialog and focus.");
  } finally {
    await context.close();
  }
}

try {
  const build = run(["--filter", "@agestyles/storefront-web", "exec", "next", "build"]);
  const [code] = await once(build, "exit");
  assert.equal(code, 0, "Next production build");
  frontend = run([
    "--filter",
    "@agestyles/storefront-web",
    "exec",
    "next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(frontendPort),
  ]);
  await waitReady();
  browser = await chromium.launch({ headless: true });
  await smoke("shared", { width: 1280, height: 900 });
  await smoke("reduced", { width: 390, height: 844 });
  await smoke("unsupported", { width: 768, height: 900 });
  assert.deepEqual(writes, [], "The local fixture must never receive a commercial write.");
} finally {
  await browser?.close();
  stop(frontend);
  server.closeAllConnections();
  server.close();
}
