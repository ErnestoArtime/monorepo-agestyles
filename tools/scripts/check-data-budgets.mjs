import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * Data budgets for limited connections (AG-126): how much the apps download for the home and
 * the catalog, and how much each Catálogo web page weighs. Starting budgets, generous on
 * purpose: they make growth visible and stop large regressions; tighten them with the numbers
 * this script prints in CI. Production on 14 dec 2026: home 1.8 kB gzip; catalog (24 cards)
 * 3.1 kB gzip, 15.5 kB raw, 0.6 kB per card.
 *
 * Usage: node tools/scripts/check-data-budgets.mjs [lighthouse-reports-dir]
 * Env: MEDUSA_BACKEND_URL (default http://127.0.0.1:19081) and MEDUSA_PUBLISHABLE_API_KEY.
 */

const API_BUDGETS = {
  // Bytes after gzip, what a phone really downloads (the API compresses responses).
  home: { gzip: 20_000, raw: 100_000 },
  catalog: { gzip: 20_000, raw: 100_000, perCard: 2_000 },
};
const PAGE_BUDGET_BYTES = 2_000_000; // Lighthouse total-byte-weight per Catálogo web page.

const api = process.env.MEDUSA_BACKEND_URL ?? "http://127.0.0.1:19081";
const key = process.env.MEDUSA_PUBLISHABLE_API_KEY;
if (!key) {
  console.error("Falta MEDUSA_PUBLISHABLE_API_KEY.");
  process.exit(2);
}

async function get(path) {
  const response = await fetch(api + path, { headers: { "x-publishable-api-key": key } });
  const body = Buffer.from(await response.arrayBuffer());
  if (!response.ok)
    throw new Error(`GET ${path} → ${response.status} ${body.toString().slice(0, 200)}`);
  return { body, json: JSON.parse(body.toString("utf8")) };
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
let failed = false;
function check(label, value, budget) {
  const ok = value <= budget;
  if (!ok) failed = true;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}: ${kb(value)} (<= ${kb(budget)})`);
}

const { json: regions } = await get("/store/regions");
const region = regions.regions?.[0]?.id ?? "";

const home = await get(`/store/agestyles/home?region_id=${region}`);
console.log("\nAPI /store/agestyles/home");
check("gzip", gzipSync(home.body).length, API_BUDGETS.home.gzip);
check("sin comprimir", home.body.length, API_BUDGETS.home.raw);

const catalog = await get(
  `/store/agestyles/catalog?region_id=${region}&sort=featured&offset=0&limit=24`,
);
const cards = catalog.json.products?.length ?? catalog.json.cards?.length ?? 0;
console.log(`\nAPI /store/agestyles/catalog (${cards} tarjetas)`);
check("gzip", gzipSync(catalog.body).length, API_BUDGETS.catalog.gzip);
check("sin comprimir", catalog.body.length, API_BUDGETS.catalog.raw);
if (cards)
  check("por tarjeta", Math.round(catalog.body.length / cards), API_BUDGETS.catalog.perCard);

const dir = process.argv[2];
if (dir) {
  console.log("\nCatálogo web (Lighthouse total-byte-weight)");
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".report.json"))
    .sort()) {
    const report = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const bytes = report.audits?.["total-byte-weight"]?.numericValue;
    if (typeof bytes !== "number") {
      console.log(`  skip ${file}: sin dato`);
      continue;
    }
    check(report.finalUrl ?? file, bytes, PAGE_BUDGET_BYTES);
  }
}

if (failed) {
  console.error(
    "\nPresupuesto de datos superado (AG-126): reduce la respuesta o ajusta el límite con motivo.",
  );
  process.exit(1);
}
console.log("\nPresupuesto de datos: ok.");
