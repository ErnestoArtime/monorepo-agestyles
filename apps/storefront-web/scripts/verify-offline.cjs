/**
 * AG-80: checks the offline service worker (public/sw.js) in a real Chromium against a tiny local
 * server: a saved store and product open offline, anything else shows the fallback, and an online
 * visit always refreshes the saved copy. Run: node scripts/verify-offline.cjs
 * Needs playwright-core (PLAYWRIGHT_CORE=path) and a Chromium (CHROMIUM_PATH=path to chrome).
 */
const http = require("http");
const fs = require("fs");
const path_ = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const sw = fs.readFileSync(path_.join(__dirname, "../public/sw.js"));
let version = "v1";
const page = (title) =>
  `<!doctype html><meta charset=utf-8><title>${title}</title><body><h1>${title}</h1><script>navigator.serviceWorker.register('/sw.js')</script>`;
const server = http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/sw.js") {
    res.writeHead(200, { "content-type": "application/javascript" });
    return res.end(sw);
  }
  const html = {
    "/tiendas/demo": `Tienda demo ${version}`,
    "/productos/p1": "Producto uno",
    "/productos/p2": "Producto dos",
    "/sin-conexion": "No hay conexión",
    "/privacidad": "Privacidad",
  }[path];
  if (!html) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(html));
});
(async () => {
  await new Promise((r) => server.listen(4173, r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext();
  const p = await context.newPage();
  const results = [];
  const check = (name, ok, extra = "") => {
    results.push(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`);
  };
  const text = async () =>
    await p
      .locator("h1")
      .first()
      .textContent()
      .catch(() => "(sin h1)");
  await p.goto("http://localhost:4173/tiendas/demo");
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload(); // now controlled
  const saved = await p.evaluate(
    () =>
      new Promise((resolve) => {
        navigator.serviceWorker.addEventListener(
          "message",
          (e) => e.data?.type === "saved" && resolve(e.data),
        );
        navigator.serviceWorker.controller.postMessage({
          type: "save",
          pages: ["/tiendas/demo", "/productos/p1", "/privacidad", "//evil.test/x"],
          images: [],
        });
      }),
  );
  check(
    "save reports 2 pages (privacidad and //evil rejected)",
    saved.pages === 2 && saved.requested === 2,
    JSON.stringify(saved),
  );
  await context.setOffline(true);
  await p.goto("http://localhost:4173/tiendas/demo");
  check("saved store offline", (await text()) === "Tienda demo v1", await text());
  await p.goto("http://localhost:4173/productos/p1");
  check("saved product offline", (await text()) === "Producto uno", await text());
  await p.goto("http://localhost:4173/productos/p2");
  check("unsaved product -> fallback", (await text()) === "No hay conexión", await text());
  await p.goto("http://localhost:4173/privacidad");
  check("non-catalogue page -> fallback", (await text()) === "No hay conexión", await text());
  const probe = await p.evaluate(() =>
    fetch("/tiendas/demo", { headers: { Accept: "text/html" } }).then((r) =>
      r.headers.get("x-agestyles-cached-at"),
    ),
  );
  check("saved copy carries its timestamp", Number(probe) > 0, probe);
  await context.setOffline(false);
  version = "v2";
  await p.goto("http://localhost:4173/tiendas/demo");
  check("online always fresh", (await text()) === "Tienda demo v2", await text());
  await new Promise((r) => setTimeout(r, 500));
  await context.setOffline(true);
  await p.goto("http://localhost:4173/tiendas/demo");
  check("copy refreshed after online visit", (await text()) === "Tienda demo v2", await text());
  console.log(results.join("\n"));
  await browser.close();
  server.close();
  if (results.some((line) => line.startsWith("FAIL"))) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
