import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const sourcePath = "apps/business-app/lib/product-list.ts";
const versions = [
  {
    commit: "ea77bef0e909fb402af0305181964de4e17e0468",
    blob: "ff70a3fb017d6529c3cca8a6476b905124862443",
  },
  {
    commit: "c07d7207f64834f59e94502ac4230e4079c5c578",
    blob: "1e16accf432a2d4ebbaa54e3ca64f7013ecc36bc",
  },
];
const gitBlob = (source) =>
  createHash("sha1")
    .update("blob " + Buffer.byteLength(source) + "\0")
    .update(source)
    .digest("hex");

// Normal invocation reads the exact blobs from the checked-out repository's Git objects.
// The explicit read-only input mode allows the same verified blobs to be supplied by a connector.
const supplied = process.env.AG312_SOURCE_JSON;
const sources = supplied
  ? JSON.parse(supplied)
  : versions.map(({ commit }) =>
      execFileSync("git", ["show", commit + ":" + sourcePath], { encoding: "utf8" }),
    );
assert.equal(sources.length, versions.length);
for (const [index, source] of sources.entries()) {
  assert.equal(gitBlob(source), versions[index].blob, "unexpected source blob");
}
const samples = Number(process.env.AG312_SAMPLES ?? "25");
const sizes = (process.env.AG312_SIZES ?? "300,1000,10000").split(",").map(Number);
assert(Number.isInteger(samples) && samples >= 2 && samples <= 100);
assert(sizes.every((size) => Number.isInteger(size) && size >= 1 && size <= 10000));

// Both versions are pure TypeScript helpers. Embed exact verified bytes in independent lexical
// scopes; only remove the type-only import and export modifiers so they can share one process.
function moduleScope(source) {
  const typeImport = 'import type { SellerProduct } from "./product-edit";';
  assert(source.startsWith(typeImport));
  return (
    "(()=>{" +
    source.slice(typeImport.length).replace(/^export /gm, "") +
    ";return {filterProducts,searchProducts,sheetChoices,sortProducts,NO_FILTERS};})()"
  );
}
function measure(original, candidate, versions, sourceMode, sizes, samples, require) {
  const { performance } = require("node:perf_hooks");
  const { cpus, arch, platform, release } = require("node:os");
  const names = [
    "Pantalón chino",
    "Camiseta básica",
    "Pulóver deportivo",
    "Pantalones cortos",
    "Camiseta con cuello",
    "Tenis blanco",
    "Zapato negro",
    "Protector",
    "Árbol",
    "Ñandú",
  ];
  const titles = [
    "XS / Blanco",
    "S / Azul",
    "M / Azul",
    "L / Blanco",
    "XL / Negro",
    "32",
    "Default variant",
    "XXL / Rojo",
  ];
  const fixtures = (n) => {
    const items = Array.from({ length: n }, (_, i) => ({
      id: "p" + i,
      title: names[i % names.length] + " " + ((i * 31) % n),
      created_at: "2026-12-" + String(1 + (i % 28)).padStart(2, "0") + "T10:00:00Z",
      status: i % 15 === 0 ? "draft" : "published",
      categories: [{ id: "c" + (i % 4), name: "Categoría " + (i % 4) }],
      variants: Array.from({ length: 6 }, (_, j) => ({
        title: titles[(i + j) % titles.length],
        id: "v" + i + "-" + j,
        sku: "AS-" + i + "-" + j,
      })),
    }));
    return {
      items,
      facts: {
        stock: new Map(items.filter((_, i) => i % 13).map((p, i) => [p.id, i % 7])),
        prices: new Map(items.filter((_, i) => i % 11).map((p, i) => [p.id, { amount: i % 50 }])),
        sales: new Map(items.filter((_, i) => i % 5 === 0).map((p) => [p.id, "rebaja"])),
      },
    };
  };
  const cases = [
    ["initial", "", {}, "new"],
    ["search-size", "pulover talla L", {}, "name"],
    ["sort-name", "", {}, "name"],
    ["sort-price", "", {}, "price"],
    ["category-stock", "", { category: "c1", stock: "out" }, "stock"],
    ["size", "", { option: "l" }, "name"],
  ];
  function run(impl, items, facts, testCase) {
    const [, query, details, sort] = testCase;
    const filters = { ...impl.NO_FILTERS, ...details };
    return [
      impl
        .sortProducts(
          impl.searchProducts(impl.filterProducts(items, filters, facts), query),
          sort,
          facts,
        )
        .map((product) => product.id),
      impl.sheetChoices(items, filters, query, facts, (product) => product.status !== "archived"),
    ];
  }
  function summarize(times) {
    const sorted = [...times].sort((a, b) => a - b);
    return {
      p50: +sorted[Math.floor(sorted.length * 0.5)].toFixed(2),
      p95: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
    };
  }
  const result = {
    scope: "CPU synthetic helper only, not browser, API, memory or Android",
    startedUtc: new Date().toISOString(),
    versions,
    sourceMode,
    environment: {
      node: process.version,
      v8: process.versions.v8,
      icu: process.versions.icu,
      architecture: arch(),
      platform: platform(),
      kernel: release(),
      visibleCpus: cpus().length,
      cpuModel: cpus()[0].model,
    },
    samplesPerVersion: samples,
    warmupsPerVersion: 4,
    order: "alternating baseline first then candidate first",
    unit: "milliseconds",
    cases: [],
  };
  for (const n of sizes) {
    const { items, facts } = fixtures(n);
    for (const testCase of cases) {
      assert.deepEqual(
        run(original, items, facts, testCase),
        run(candidate, items, facts, testCase),
      );
      for (let i = 0; i < 4; i++) {
        run(original, items, facts, testCase);
        run(candidate, items, facts, testCase);
      }
      const raw = [[], []];
      for (let i = 0; i < samples; i++) {
        for (const j of i % 2 ? [1, 0] : [0, 1]) {
          const start = performance.now();
          run([original, candidate][j], items, facts, testCase);
          raw[j].push(performance.now() - start);
        }
      }
      result.cases.push({
        n,
        scenario: testCase[0],
        parity: true,
        baseline: { ...summarize(raw[0]), samples: raw[0] },
        candidate: { ...summarize(raw[1]), samples: raw[1] },
      });
    }
  }
  result.completedUtc = new Date().toISOString();
  console.log(JSON.stringify(result, null, 2));
}
const childSource =
  'import assert from "node:assert/strict";\n' +
  'import {createRequire} from "node:module";\n' +
  "const require=createRequire(import.meta.url);\n" +
  "const original=" +
  moduleScope(sources[0]) +
  ";const candidate=" +
  moduleScope(sources[1]) +
  ";(" +
  measure.toString() +
  ")(original,candidate," +
  JSON.stringify(versions) +
  "," +
  JSON.stringify(supplied ? "verified-source-json" : "git-show") +
  "," +
  JSON.stringify(sizes) +
  "," +
  samples +
  ",require);\n";
const result = spawnSync(process.execPath, ["--input-type=module-typescript"], {
  input: childSource,
  encoding: "utf8",
  maxBuffer: 1024 * 1024 * 8,
});
if (result.status !== 0) {
  process.stderr.write(result.stderr ?? String(result.error));
  process.exit(result.status ?? 1);
}
process.stdout.write(result.stdout);
