/**
 * Manual synthetic benchmark for storefront-catalog.ts (not part of CI gates).
 * No network, credentials, database, provider, or production data.
 * Run from checkout: node apps/commerce-api/benchmarks/catalog.mjs 1000
 * Node 24's TypeScript type stripping executes the actual sources.
 */
import { registerHooks } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { availableParallelism, cpus, totalmem } from "node:os";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import "../test/fixtures/relative-ts.mjs";

const root = new URL("../../../", import.meta.url);
const domain = new URL("packages/domain/src/", root);
// Resolve the two known workspace source imports explicitly even without pnpm install.
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === "@agestyles/domain/store-closure" ||
      specifier === "@agestyles/domain/havana"
    ) {
      return next(new URL(specifier.split("/").at(-1) + ".ts", domain).href, context);
    }
    return next(specifier, context);
  },
});
const { catalogWithSoldOut, parseCatalogQuery, queryCatalog, clearCatalogCache } =
  await import("../src/lib/storefront-catalog.ts");
const revision =
  process.env.BENCHMARK_SOURCE_SHA ??
  execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: fileURLToPath(root),
    encoding: "utf8",
  }).trim();
const n = Number(process.argv[2] ?? 1000);
const samples = Number(process.argv[3] ?? 12);
assert(Number.isSafeInteger(n) && n >= 100 && n <= 50000, "products must be 100..50000");
assert(Number.isSafeInteger(samples) && samples >= 10 && samples <= 100, "samples must be 10..100");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const canonical = (o) => JSON.stringify(o);

function fixture(n) {
  const categories = Array.from({ length: 10 }, (_, i) => ({
    id: "pcat_" + i,
    name: [
      "Ropa",
      "Calzado",
      "Accesorios",
      "Hogar",
      "Deportes",
      "Camisas",
      "Pantalones",
      "Mochilas",
      "Electricidad",
      "Otras",
    ][i],
    parent_category_id: i > 4 ? "pcat_0" : null,
  }));
  const sellers = Array.from({ length: 3 }, (_, i) => ({
    id: "sel_" + i,
    name: "Tienda " + i,
    metadata: {},
  }));
  const products = [];
  const offers = [];
  for (let i = 0; i < n; i++) {
    const id = "prod_" + String(i).padStart(6, "0");
    const created_at = new Date(Date.UTC(2026, 0, 1) + i * 40000).toISOString();
    const variants = ["S / Azul", "M / Verde", "XL / Negro"].map((title, j) => ({
      id: id + "_v" + j,
      title,
    }));
    products.push({
      id,
      title: ["Camiseta", "Zapato", "Pantalón", "Bolso", "Vestido"][i % 5] + " Modelo " + i,
      handle: "item-" + i,
      thumbnail: "https://example.invalid/" + i + "/0.webp",
      images: Array.from({ length: 4 }, (_, j) => ({
        url: "https://example.invalid/" + i + "/" + j + ".webp",
      })),
      metadata: {
        agestyles_first_published_at: created_at,
        catalog_specifications: { Material: i % 2 ? "Algodón" : "Cuero" },
      },
      created_at,
      categories: [categories[i % 10]],
      options: [{ title: "Color", values: ["Azul", "Verde", "Negro"].map((value) => ({ value })) }],
      variants,
      attributes: [
        { name: "Talla", values: ["S", "M", "XL"].map((name) => ({ name })) },
        { name: "Marca", values: [{ name: "Marca " + (i % 8) }] },
      ],
    });
    for (let j = 0; j < 3; j++) {
      const seller = sellers[(i + j) % 3];
      offers.push({
        id: "offer_" + i + "_" + j,
        product_id: id,
        variant_id: variants[j].id,
        seller_id: seller.id,
        seller: { id: seller.id, name: seller.name },
        in_stock: (i + j) % 9 !== 0,
        calculated_price: {
          calculated_amount: 10 + (i % 30) + j,
          original_amount: 12 + (i % 30) + j,
          currency_code: "usd",
        },
        prices: [],
      });
    }
  }

  const payloads = new Map();
  const sources = [
    ["/store/products", "products", products],
    ["/store/offers", "offers", offers],
    ["/store/sellers", "sellers", sellers],
    ["/store/product-categories", "product_categories", categories],
  ];
  for (const [path, key, rows] of sources) {
    for (let off = 0; off < rows.length; off += 100) {
      payloads.set(
        path + ":" + off,
        canonical({ [key]: rows.slice(off, off + 100), count: rows.length }),
      );
    }
  }
  let calls = 0;
  let bytes = 0;
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const key = u.pathname + ":" + (u.searchParams.get("offset") || "0");
    const data = payloads.get(key);
    assert(data, "Unexpected request: " + key);
    calls++;
    bytes += Buffer.byteLength(data);
    return new Response(data, { status: 200, headers: { "Content-Type": "application/json" } });
  };
  // Exact expected count, since every source page has an explicit count.
  return {
    offers: offers.length,
    expectedCalls: sources.reduce((sum, [, , rows]) => sum + Math.ceil(rows.length / 100), 0),
    counts: () => ({ calls, bytes }),
    reset: () => {
      calls = 0;
      bytes = 0;
    },
    restore: () => {
      globalThis.fetch = orig;
    },
  };
}
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.max(0, Math.ceil(a.length * p) - 1)];
const rounded = (x) => Math.round(x * 100) / 100;
const summary = (a) => ({
  p50: rounded(pct(a, 0.5)),
  p95: rounded(pct(a, 0.95)),
  min: rounded(Math.min(...a)),
  max: rounded(Math.max(...a)),
});
const tasks = [
  { sort: "featured" },
  { sort: "newest" },
  { sort: "price_asc", offset: "240" },
  { q: "camiseta", sort: "featured", size: "M" },
  { q: "camiseta", sort: "newest", seller_id: "sel_1" },
  { q: "zaptao", sort: "featured" },
  { q: "absurdox", sort: "newest" },
];
const mem = () => process.memoryUsage().rss / 2 ** 20;

async function run() {
  const f = fixture(n);
  const cold = [];
  const concurrent = [];
  const hot = [];
  const callCounts = [];
  const conCounts = [];
  const hotCounts = [];
  const coldRss = [];
  const hotRss = [];
  let hash = null;
  let firstCount = 0;
  const work = async (raw) => {
    const query = parseCatalogQuery(raw);
    const cards = await catalogWithSoldOut(
      "region_fixture",
      "pk_fixture",
      new Map(),
      query.seller_id,
    );
    return queryCatalog(cards, query);
  };
  try {
    for (let i = -2; i < samples; i++) {
      clearCatalogCache();
      f.reset();
      const start = performance.now();
      const result = await work({ sort: "featured" });
      const elapsed = performance.now() - start;
      const h = sha(canonical(result));
      if (hash) assert.equal(hash, h, "cold result changed");
      hash = h;
      firstCount = result.count;
      assert.equal(firstCount, n);
      assert.equal(f.counts().calls, f.expectedCalls);
      if (i >= 0) {
        cold.push(elapsed);
        callCounts.push(f.counts());
        coldRss.push(mem());
      }
    }
    for (let i = -2; i < samples; i++) {
      clearCatalogCache();
      f.reset();
      const start = performance.now();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => work({ sort: "featured" })),
      );
      const elapsed = performance.now() - start;
      for (const result of results)
        assert.equal(sha(canonical(result)), hash, "singleflight result mismatch");
      assert.equal(f.counts().calls, f.expectedCalls, "duplicate index build");
      if (i >= 0) {
        concurrent.push(elapsed);
        conCounts.push(f.counts());
      }
    }
    const hotScenarios = {};
    const hotHashes = {};
    const rawHot = {};
    for (const task of tasks) {
      // Prime outside timing once per scenario to prevent TTL expiry contaminating hot results.
      clearCatalogCache();
      await work(task);
      const label = canonical(task);
      const timings = [];
      for (let i = -2; i < samples; i++) {
        f.reset();
        const start = performance.now();
        const result = await work(task);
        const elapsed = performance.now() - start;
        const h = sha(canonical(result));
        if (hotHashes[label]) assert.equal(h, hotHashes[label], "hot result changed");
        hotHashes[label] = h;
        assert.equal(f.counts().calls, 0, "hot cache expired; re-run in quieter runner");
        if (task.seller_id) {
          assert(
            result.products.every((card) =>
              card.sellers.every((seller) => seller.id === task.seller_id),
            ),
            "seller scope leaked",
          );
        }
        if (i >= 0) {
          timings.push(elapsed);
          hotCounts.push(f.counts());
          hot.push(elapsed);
          hotRss.push(mem());
        }
      }
      hotScenarios[label] = summary(timings);
      rawHot[label] = timings;
    }
    const unique = (xs) => [...new Set(xs.map(canonical))].map(JSON.parse);
    return {
      source: revision,
      seed: "deterministic-v1",
      mock: "JSON Response with pre-serialized page",
      environment: {
        node: process.version,
        v8: process.versions.v8,
        platform: process.platform,
        arch: process.arch,
        cpu: cpus()[0]?.model,
        availableParallelism: availableParallelism(),
        totalMemMiB: Math.round(totalmem() / 2 ** 20),
      },
      n,
      offers: f.offers,
      firstCount,
      samples,
      cold: summary(cold),
      coldFetch: unique(callCounts),
      concurrent5Wall: summary(concurrent),
      concurrentFetch: unique(conCounts),
      hot: summary(hot),
      hotFetch: unique(hotCounts),
      hotScenarios,
      coldRssPeakMiB: rounded(Math.max(...coldRss)),
      hotRssPeakMiB: rounded(Math.max(...hotRss)),
      featuredSha256: hash,
      hotHashes,
      raw: {
        cold,
        concurrent5Wall: concurrent,
        hot: rawHot,
        coldRss,
        hotRss,
        callCounts,
        conCounts,
        hotCounts,
      },
    };
  } finally {
    clearCatalogCache();
    f.restore();
  }
}
console.log(JSON.stringify(await run(), null, 2));
