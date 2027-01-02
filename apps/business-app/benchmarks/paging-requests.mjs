import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);

const sourceCommit = "deb523f9d61074952bba634e4731439559cb380a";
const versions = [
  ["apps/business-app/lib/pages.ts", "a0ef98773251125bd7f560a1d927e7852f60f6ab"],
  ["apps/business-app/lib/offer-skus.ts", "bfedf667e8f9970a01133cfd5e704754d1d65a8c"],
  ["apps/business-app/app/(tabs)/products.tsx", "5ba46162113bc833b820d83c10c6543df13a0708"],
];
const supplied = process.env.AG_PAGING_SOURCES;
const sources = supplied
  ? JSON.parse(supplied)
  : versions.map(([path]) =>
      execFileSync("git", ["show", sourceCommit + ":" + path], { encoding: "utf8" }),
    );
assert.equal(sources.length, versions.length);
for (let i = 0; i < versions.length; i++) {
  const source = sources[i];
  const sha = createHash("sha1")
    .update("blob " + Buffer.byteLength(source) + "\0")
    .update(source)
    .digest("hex");
  assert.equal(sha, versions[i][1], versions[i][0]);
}
// The current Products screen does not export its loop; extract it verbatim by source markers.
const start = sources[2].indexOf("const products = new Map<string, SellerProduct>();");
const end = sources[2].indexOf("      // Variants have no SKU", start);
assert(start >= 0 && end > start);
const loop = sources[2].slice(start, end);
const named = {
  pages: sources[0],
  offer: sources[1],
  products:
    "export async function loadProducts(request){const sequence=0,latest={current:0};" +
    loop +
    "return [...products.values()];}",
};
const tsPath = require.resolve(process.env.AG_PAGING_TYPESCRIPT ?? "typescript", {
  paths: [process.cwd()],
});
const ts = (await import(pathToFileURL(tsPath).href)).default;
assert.equal(ts.version, "5.9.3");
function load(name) {
  const out = ts.transpileModule(named[name], {
    fileName: name + ".ts",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("module", "exports", out.outputText)(module, module.exports);
  return module.exports;
}
const { fetchAll } = load("pages");
const { loadOfferIndex } = load("offer");
const { loadProducts } = load("products");
function fake(n) {
  const rows = {
    "/vendor/products": Array.from({ length: n }, (_, i) => ({
      id: "p" + i,
      title: "Producto " + i,
    })),
    "/vendor/inventory-items": Array.from({ length: n * 6 }, (_, i) => ({
      id: "i" + i,
      sku: "SKU" + i,
    })),
    "/store/offers": Array.from({ length: n * 6 }, (_, i) => ({
      id: "o" + i,
      product_id: "p" + Math.floor(i / 6),
      variant_id: "v" + i,
      sku: "SKU" + i,
      inventory_quantity: i % 7,
      in_stock: i % 7 > 0,
      calculated_price: { calculated_amount: i % 80, currency_code: "usd" },
    })),
  };
  const events = {};
  let active = 0;
  let maxActive = 0;
  const request = async (path) => {
    const url = new URL(path, "https://synthetic.invalid");
    const key = url.pathname;
    events[key] = (events[key] || 0) + 1;
    active++;
    maxActive = Math.max(maxActive, active);
    await Promise.resolve();
    active--;
    const data = rows[key];
    if (!data)
      return key === "/store/regions"
        ? { regions: [{ id: "r1" }] }
        : key === "/vendor/agestyles/discounts"
          ? { offers: [], sales: [] }
          : { stock_locations: [] };
    const offset = Number(url.searchParams.get("offset") || 0);
    const limit = Number(url.searchParams.get("limit") || 100);
    const responseKey =
      key === "/vendor/products"
        ? "products"
        : key === "/store/offers"
          ? "offers"
          : "inventory_items";
    return { [responseKey]: data.slice(offset, offset + limit), count: data.length };
  };
  return { request, events, max: () => maxActive };
}
const cases = [];
for (const n of [300, 1000, 10000]) {
  const p = fake(n);
  const products = await loadProducts(p.request);
  const [index] = await Promise.all([
    loadOfferIndex(p.request, "shop"),
    p.request("/vendor/agestyles/discounts"),
  ]);
  assert.equal(products.length, n);
  assert.equal(index.skus.size, Math.min(n * 6, 5000));
  const q = fake(n);
  const [stock, catalog] = await Promise.all([
    fetchAll(q.request, "/vendor/inventory-items", "inventory_items"),
    fetchAll(q.request, "/vendor/products", "products"),
    q.request("/vendor/agestyles/discounts"),
    q.request("/vendor/stock-locations?limit=50"),
  ]);
  cases.push({
    n,
    syntheticOffersAndInventoryItems: n * 6,
    products: {
      requests: p.events,
      totalRequests: Object.values(p.events).reduce((a, b) => a + b, 0),
      maxScheduledRequests: p.max(),
      publicOfferRecords: index.skus.size,
      productRecords: products.length,
    },
    inventory: {
      requests: q.events,
      totalRequests: Object.values(q.events).reduce((a, b) => a + b, 0),
      maxScheduledRequests: q.max(),
      stockRecords: stock.rows.length,
      stockComplete: stock.complete,
      productRecords: catalog.rows.length,
      productComplete: catalog.complete,
    },
  });
}
console.log(
  JSON.stringify(
    {
      scope:
        "Synthetic request counts; no real network, database, latency or browser. Full rights and no fallback branch; fake discounts payload is empty. Count scheduled promises, not HTTP concurrency.",
      sourceCommit,
      versions,
      sourceMode: supplied ? "verified connector bytes" : "git show",
      node: process.version,
      typescript: ts.version,
      executedUtc: new Date().toISOString(),
      cases,
    },
    null,
    2,
  ),
);
