import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const sourceCommit = "0eb5655037085f9fb1e541d977f611371266fc46";
const versions = [
  ["apps/business-app/lib/pages.ts", "a0ef98773251125bd7f560a1d927e7852f60f6ab"],
  ["apps/business-app/app/(tabs)/inventory.tsx", "9f09b9a67ab1d1274ad911e6686844fb7f4dd246"],
  ["apps/business-app/lib/stock-edit.ts", "b012eb612b9824b3be19a442ac18f412a1d22517"],
  ["apps/business-app/lib/variants.ts", "df50a91f410c02e8b76c94c2202c5a393cebef73"],
  ["packages/domain/src/inventory-analysis.ts", "272bba75a4f5d3ffb6f02e579fdcb8189f0d957b"],
  [
    "apps/commerce-api/src/lib/inventory-page-reader.ts",
    "9cd9e153665783b54f4da5b7a8a2047fd6e67961",
  ],
  ["apps/commerce-api/src/lib/inventory-page-rules.ts", "01de7f8426789302042c52ceceab997b6f734313"],
  ["apps/commerce-api/src/lib/product-sale-rules.ts", "e4f9004ffb463fea83ecde532e6cfff1e99f235b"],
  ["apps/business-app/lib/inventory-workbook.ts", "3572fd7ed65e4e3bc72ae4b2c062622ee063c4b7"],
  ["packages/domain/src/xlsx.ts", "7a195de5a2ba762c34716b319d5049782418bf15"],
  ["packages/domain/src/inflate.ts", "78d34e9386ec41b5bc0a3cfc931179324e9b6748"],
];
const supplied = process.env.AG_INVENTORY_SOURCES_FILE;
const sources = supplied
  ? JSON.parse(readFileSync(supplied, "utf8"))
  : versions.map(([path]) =>
      execFileSync("git", ["show", sourceCommit + ":" + path], { encoding: "utf8" }),
    );
assert.equal(sources.length, versions.length);
for (let i = 0; i < versions.length; i++) {
  const src = sources[i];
  const hash = createHash("sha1")
    .update("blob " + Buffer.byteLength(src) + "\0")
    .update(src)
    .digest("hex");
  assert.equal(hash, versions[i][1], versions[i][0]);
}
const tsPath = require.resolve(process.env.AG_INVENTORY_TYPESCRIPT ?? "typescript", {
  paths: [process.cwd()],
});
const ts = (await import(pathToFileURL(tsPath).href)).default;
assert.equal(ts.version, "5.9.3");
const fflatePath = require.resolve(process.env.AG_INVENTORY_FFLATE ?? "fflate", {
  paths: [process.cwd()],
});
const fflate = require(fflatePath);
const hash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const screen = sources[1];
const slice = (start, end, from = 0) => {
  const a = screen.indexOf(start, from),
    b = screen.indexOf(end, a);
  assert(a >= 0 && b > a);
  return screen.slice(a, b);
};
// Extract actual non-React loader and rows expressions; keep state setters and fixtures inert.
const legacyLoader = slice(
  "const [inventory, products, prices, places] = await Promise.all([",
  "      setWarning(",
);
const fullName = slice("const fullName =", "\n\n/** Rows drawn");
const stockState = slice("function stockState(level: Level)", "\n\nexport default");
const rowExpression = slice(
  "items.flatMap((item) => {",
  ",\n    [items, identify, moved],",
  screen.indexOf("  const rows = useMemo("),
);
const named = {
  pages: sources[0],
  stock: sources[2],
  variants: sources[3],
  domain: sources[4],
  reader: sources[5],
  rules: sources[6],
  prices: sources[7],
  workbook: sources[8],
  xlsx: sources[9],
  inflate: sources[10],
  legacy: `
 import {fetchAll} from "pages";
 import {catalogIndex,levelFact} from "domain";
 import {variantLabel} from "variants";
 import {freeUnits} from "stock";
 ${fullName}
 ${stockState}
 export {stockState};
 export async function loadLegacy(request,rights){
 const seller={id:"seller-a"},generation={current:0},rev=0,seesProducts=rights.products,canPrice=rights.offers;
 const state={};const setSeveralPlaces=()=>{},setItems=v=>state.items=v,setTruncated=v=>state.truncated=v,setCatalog=v=>state.catalog=v,setOffers=v=>state.offers=v;
 ${legacyLoader}
 return state;
 }
 export function recordsLegacy({items,catalog,offers},canPrice){
 const identify=catalogIndex(catalog,canPrice?offers:offers.map(o=>({...o,price:null}))),moved=undefined;
 return ${rowExpression};
 }`,
};
const modules = {};
const mapping = {
  "@agestyles/domain/inventory-analysis": "domain",
  "./product-sale-rules": "prices",
  "./inventory-page-rules": "rules",
  "@agestyles/domain/inflate": "inflate",
};
function load(name) {
  if (modules[name]) return modules[name].exports;
  const result = { exports: {} };
  modules[name] = result;
  const out = ts.transpileModule(named[name], {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  });
  assert.equal(out.diagnostics.length, 0, name + " parse");
  new Function("require", "module", "exports", out.outputText)(
    (n) =>
      n === "@medusajs/framework/utils"
        ? { MedusaError: Error }
        : n === "fflate"
          ? fflate
          : mapping[n]
            ? load(mapping[n])
            : named[n]
              ? load(n)
              : require(n),
    result,
    result.exports,
  );
  return result.exports;
}
const { loadLegacy, recordsLegacy, stockState: legacyStockState } = load("legacy");
const { inventorySearch, admits, totals, breakdown, inventoryFacetChoices } = load("domain");
const { readInventoryPage } = load("reader");
const { inventoryWorkbook } = load("workbook");
const { xlsxToTable } = load("xlsx");
const sizes = ["XS", "S", "M", "L", "XL", "XXL"];
const pad = (n) => String(n).padStart(6, "0");
const sku = (n) => "SKU-" + pad(n);
const baseQuery = {
  q: "",
  stock: "all",
  filters: {},
  facet: "size",
  breakdown: "warehouse",
  offset: 0,
  limit: 40,
};
const roles = {
  owner: {
    products: true,
    offers: true,
    context: {
      actorType: "member",
      actorId: "member-a",
      sellerId: "seller-a",
      sellerMemberId: "member-ship-a",
      permissionsEnforced: true,
      permissions: { inventory_items: "view", products: "view", offers: "view" },
    },
  },
  inventory: {
    products: false,
    offers: false,
    context: {
      actorType: "member",
      actorId: "member-a",
      sellerId: "seller-a",
      sellerMemberId: "member-ship-a",
      permissionsEnforced: true,
      permissions: { inventory_items: "view" },
    },
  },
};
function fixture(n) {
  const products = [],
    items = [],
    offers = [],
    variants = [],
    legacyOffers = [],
    publicOffers = [],
    productLinks = [];
  const locations = Array.from({ length: 4 }, (_, i) => ({ id: "w" + i, name: "Almacén " + i }));
  for (let p = 0; p < n; p++) {
    const draft = p % 10 === 0,
      productId = "p" + pad(p),
      title = (p % 2 ? "Pullover " : "Jeans ") + pad(p);
    const product = {
      id: productId,
      title,
      thumbnail: "https://synthetic.invalid/media/" + productId + ".webp",
      status: draft ? "draft" : "published",
      categories: [{ name: p % 2 ? "Ropa" : "Pantalones" }],
      variants: [],
      product_attribute_values: [
        { name: p % 2 ? "Algodón" : "Denim", attribute: { name: "Marca" } },
        { name: p % 3 ? "Azul" : "Negro", attribute: { name: "Color" } },
      ],
    };
    products.push(product);
    if (draft) productLinks.push({ seller_id: "seller-a", product_id: productId });
    for (let j = 0; j < 6; j++) {
      const i = p * 6 + j,
        itemId = "i" + pad(i),
        variantId = "v" + pad(i),
        titleVariant = sizes[j],
        code = sku(i);
      const physical = i % 13,
        reserved = physical > 0 && i % 4 === 0 ? 1 : 0,
        hasLevel = i % 97 !== 0;
      const levels = hasLevel
        ? [
            {
              location_id: locations[i % 4].id,
              stocked_quantity: physical,
              reserved_quantity: reserved,
            },
          ]
        : [];
      const price = draft ? null : ((p % 45) * 100 + 125) / 100;
      variants.push({ id: variantId, product_id: productId, title: titleVariant, sku: code });
      product.variants.push({ id: variantId, title: titleVariant, sku: code });
      const native = draft
        ? [
            {
              id: variantId,
              title: titleVariant,
              sku: code,
              product: { id: productId, title, thumbnail: product.thumbnail },
            },
          ]
        : [];
      items.push({
        id: itemId,
        title: "Pieza " + code,
        sku: code,
        variants: native,
        location_levels: levels,
      });
      legacyOffers.push({
        product_id: productId,
        variant_id: variantId,
        sku: code,
        price,
        currency_code: "usd",
        available: hasLevel ? Math.max(0, physical - reserved) : null,
      });
      if (!draft) {
        offers.push({
          id: "o" + pad(i),
          seller_id: "seller-a",
          product_id: productId,
          variant_id: variantId,
          sku: code,
          inventory_item_link: { inventory_item_id: itemId, required_quantity: 1 },
          prices: [
            {
              id: "price" + pad(i),
              amount: price,
              currency_code: "usd",
              price_rules: [{ attribute: "offer_id", value: "o" + pad(i) }],
            },
          ],
        });
        publicOffers.push({
          id: "o" + pad(i),
          sku: code,
          product_id: productId,
          product: { id: productId, title, thumbnail: product.thumbnail },
          product_variant: { id: variantId, title: titleVariant },
        });
      }
    }
  }
  // Prepared maps simulate indexed access. This intentionally does not emulate SQL costs.
  const tables = {
    inventory_item_seller: items.map((i) => ({ seller_id: "seller-a", inventory_item_id: i.id })),
    stock_location_seller: locations.map((l) => ({
      seller_id: "seller-a",
      stock_location_id: l.id,
    })),
    inventory_item: items,
    stock_location: locations,
    product_seller: productLinks,
    product_change_action: [],
    offer: offers,
    product_variant: variants,
    product: products,
  };
  const indexed = Object.fromEntries(
    Object.entries(tables).map(([entity, rows]) => [
      entity,
      new Map(rows.flatMap((r) => (r.id ? [[r.id, r]] : []))),
    ]),
  );
  return { products, items, offers, legacyOffers, publicOffers, locations, tables, indexed };
}
function account(stats, key, rows, payload) {
  const present = stats.byRoute[key] ?? { requests: 0, records: 0, logicalJsonBytes: 0 };
  present.requests++;
  present.records += rows;
  present.logicalJsonBytes += Buffer.byteLength(JSON.stringify(payload));
  stats.byRoute[key] = present;
}
const stats = () => ({ byRoute: {} });
function aggregate(s) {
  return {
    ...s,
    totalRequests: Object.values(s.byRoute).reduce((a, v) => a + v.requests, 0),
    totalRecords: Object.values(s.byRoute).reduce((a, v) => a + v.records, 0),
    logicalJsonBytes: Object.values(s.byRoute).reduce((a, v) => a + v.logicalJsonBytes, 0),
  };
}
function legacyPort(f, stats) {
  return async (path) => {
    const url = new URL(path, "https://synthetic.invalid"),
      route = url.pathname;
    const offset = Number(url.searchParams.get("offset") ?? 0),
      limit = Number(url.searchParams.get("limit") ?? 50);
    let payload;
    const collection =
      route === "/vendor/inventory-items"
        ? ["inventory_items", f.items]
        : route === "/vendor/products"
          ? ["products", f.products]
          : route === "/store/offers"
            ? ["offers", f.publicOffers]
            : route === "/vendor/stock-locations"
              ? ["stock_locations", f.locations]
              : null;
    if (collection)
      payload = {
        [collection[0]]: collection[1].slice(offset, offset + limit),
        count: collection[1].length,
      };
    else if (route === "/vendor/agestyles/discounts")
      payload = { offers: f.legacyOffers, sales: [] };
    else if (route === "/store/regions") payload = { regions: [{ id: "r-fixture" }] };
    else throw Error("Unexpected legacy route " + route);
    const rows = Object.values(payload).find(Array.isArray) ?? [];
    account(stats, route, rows.length, payload);
    // Legacy JSON really crosses the HTTP boundary. Simulate decoding, not a network.
    return JSON.parse(JSON.stringify(payload));
  };
}
function graphPort(f, stats) {
  return {
    async listSellerMembers(filters) {
      const membership = { id: "member-ship-a", seller_id: "seller-a", member_id: "member-a" };
      assert(Object.entries(filters).every(([k, v]) => membership[k] === v));
      account(stats, "membership", 1, [membership]);
      return [membership];
    },
    async graph({ entity, fields, filters, pagination }) {
      let all;
      if (Array.isArray(filters.id))
        all = filters.id.flatMap((id) =>
          f.indexed[entity].has(id) ? [f.indexed[entity].get(id)] : [],
        );
      else {
        assert(filters.seller_id === "seller-a" || entity === "product_change_action");
        all = f.tables[entity];
      }
      const { skip, take } = pagination;
      let data = all.slice(skip, skip + take);
      // Exact requested field masks for role-specific Graph projections (logical bytes only).
      if (entity === "offer")
        data = data.map(({ prices, sku, ...row }) => ({
          ...row,
          ...(fields.includes("sku") ? { sku } : {}),
          ...(fields.some((x) => x.startsWith("prices.")) ? { prices } : {}),
        }));
      if (entity === "inventory_item")
        data = data.map(({ variants, ...row }) => ({
          ...row,
          ...(fields.some((x) => x.startsWith("variants."))
            ? { variants: variants.map((v) => ({ ...v, product: { id: v.product.id } })) }
            : {}),
        }));
      const payload = { data, metadata: { count: all.length, skip } };
      account(stats, entity, data.length, payload);
      return payload;
    },
  };
}
function legacyProject(records, state, q, prices) {
  const queried = records.filter(inventorySearch(q.q));
  const matched = queried.filter((row) => admits(row.fact, q.filters));
  const visible = matched.filter(
    (row) => q.stock === "all" || legacyStockState(row.level) === q.stock,
  );
  const facet = inventoryFacetChoices(
    queried.filter((row) => q.stock === "all" || legacyStockState(row.level) === q.stock),
    q.filters,
    q.facet,
  );
  const groups = new Map();
  for (const row of visible) {
    const key = row.name?.id || row.key;
    const bucket = groups.get(key) ?? [];
    bucket.push(row);
    groups.set(key, bucket);
  }
  const counts = { all: matched.length, empty: 0, low: 0, available: 0, unknown: 0 };
  for (const row of matched) counts[legacyStockState(row.level)]++;
  const sum = totals(visible),
    parts = breakdown(visible, q.breakdown);
  const mask = ({ value, unpriced, ...rest }) => (prices ? { value, unpriced, ...rest } : rest);
  const page = [...groups.values()]
    .slice(q.offset, q.offset + q.limit)
    .flat()
    .map((row) => ({
      inventoryItemId: row.item.id,
      locationId: row.level.location_id,
      title: row.title,
      sku: row.sku,
      name: row.name,
      fact: prices ? row.fact : (({ price, ...rest }) => rest)(row.fact),
    }));
  return {
    complete: !state.truncated,
    matchedRecords: visible.length,
    matchedGroups: groups.size,
    loadedRecords: records.length,
    totals: mask(sum),
    stockCounts: counts,
    facets: facet,
    breakdown: parts.map(mask),
    page,
  };
}
function graphProjection(r) {
  return { ...r, page: r.groups.flatMap((g) => g.rows) };
}
function comparable(r) {
  const canonicalRows = r.page.map(({ inventoryItemId, locationId, title, sku, name, fact }) => ({
    inventoryItemId,
    locationId,
    title,
    sku,
    name,
    fact,
  }));
  // Stable hash by key, not JavaScript object insertion order.
  const stable = (v) =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, stable(v[k])]),
          )
        : v;
  return {
    complete: r.complete,
    matchedRecords: r.matchedRecords,
    matchedGroups: r.matchedGroups,
    loadedRecords: r.loadedRecords,
    totals: r.totals,
    stockCounts: r.stockCounts,
    facetHash: hash(stable(r.facets)),
    breakdownHash: hash(stable(r.breakdown)),
    pageHash: hash(stable(canonicalRows)),
    stockHash: hash(
      stable(
        canonicalRows.map(({ inventoryItemId, locationId, fact }) => ({
          inventoryItemId,
          locationId,
          physical: fact.physical,
          reserved: fact.reserved,
          available: fact.available,
        })),
      ),
    ),
    pageRecords: r.page.length,
  };
}
const sampleCount = Number(process.env.AG_INVENTORY_SAMPLES ?? 5);
assert(Number.isInteger(sampleCount) && sampleCount >= 3 && sampleCount <= 15);
function measurement() {
  const start = performance.now(),
    cpu = process.cpuUsage(),
    before = process.memoryUsage();
  return () => {
    const delta = process.cpuUsage(cpu),
      after = process.memoryUsage();
    return {
      wallMs: +(performance.now() - start).toFixed(2),
      cpuMs: +((delta.user + delta.system) / 1000).toFixed(2),
      rssBeforeMiB: +(before.rss / 2 ** 20).toFixed(2),
      rssAfterMiB: +(after.rss / 2 ** 20).toFixed(2),
      heapBeforeMiB: +(before.heapUsed / 2 ** 20).toFixed(2),
      heapAfterMiB: +(after.heapUsed / 2 ** 20).toFixed(2),
      processHighWaterMiB: +(process.resourceUsage().maxRSS / 1024).toFixed(2),
    };
  };
}
async function worker(n, method, role) {
  const f = fixture(n),
    rights = roles[role];
  const selected = { ...baseQuery, q: "sku " + sku(7) },
    far = { ...baseQuery, q: "sku " + sku(n * 6 - 1) };
  const mixed = {
    ...baseQuery,
    q: "Pullover",
    filters: { size: "M", warehouse: "Almacén 0" },
    stock: "low",
    facet: "brand",
    breakdown: "category",
  };
  const samples = [];
  let result;
  for (let i = -1; i < sampleCount; i++) {
    global.gc?.();
    const start = measurement(),
      initialStats = stats();
    let initial, state, records;
    if (method === "legacy") {
      state = await loadLegacy(legacyPort(f, initialStats), rights);
      records = recordsLegacy(state, rights.offers);
      initial = legacyProject(records, state, baseQuery, rights.offers);
    } else
      initial = graphProjection(
        await readInventoryPage(rights.context, graphPort(f, initialStats), baseQuery),
      );
    const initialCost = start();
    const selectedStats = stats(),
      second = measurement();
    let match;
    if (method === "legacy") match = legacyProject(records, state, selected, rights.offers);
    else
      match = graphProjection(
        await readInventoryPage(rights.context, graphPort(f, selectedStats), selected),
      );
    const selectedCost = second();
    // Far probe intentionally outside the old 2000-record cap for large cases.
    const farStats = stats();
    let late;
    if (method === "legacy") late = legacyProject(records, state, far, rights.offers);
    else
      late = graphProjection(await readInventoryPage(rights.context, graphPort(f, farStats), far));
    let mixedResult;
    if (i === sampleCount - 1) {
      const mixedStats = stats();
      mixedResult =
        method === "legacy"
          ? legacyProject(records, state, mixed, rights.offers)
          : graphProjection(
              await readInventoryPage(rights.context, graphPort(f, mixedStats), mixed),
            );
    }
    let worksheetHash = null;
    if (match.complete && match.matchedGroups <= 40 && match.page.length === match.matchedRecords) {
      const table = await xlsxToTable(inventoryWorkbook(match.page, rights.offers));
      worksheetHash = hash(table);
    }
    result = {
      initial: comparable(initial),
      selected: comparable(match),
      far: comparable(late),
      ...(mixedResult ? { mixed: comparable(mixedResult) } : {}),
      worksheetHash,
      initialPageJsonBytes: Buffer.byteLength(
        JSON.stringify(method === "graph" ? { ...initial, page: undefined } : initial.page),
      ),
      legacyCatalogComplete: method === "legacy" ? state.catalog.length === n : undefined,
    };
    if (i >= 0)
      samples.push({
        initial: initialCost,
        selected: selectedCost,
        initialReads: aggregate(initialStats),
        selectedReads: aggregate(selectedStats),
        farReads: aggregate(farStats),
      });
  }
  return {
    n,
    method,
    role,
    fixture: { products: n, inventoryItems: n * 6, offers: f.offers.length },
    samples,
    result,
  };
}
function percentile(a, p) {
  return [...a].sort((x, y) => x - y)[Math.max(0, Math.ceil(a.length * p) - 1)];
}
function summarize(worker) {
  const samples = worker.samples;
  return {
    initialWallP50: percentile(
      samples.map((s) => s.initial.wallMs),
      0.5,
    ),
    initialWallP95: percentile(
      samples.map((s) => s.initial.wallMs),
      0.95,
    ),
    initialCpuP50: percentile(
      samples.map((s) => s.initial.cpuMs),
      0.5,
    ),
    selectedWallP50: percentile(
      samples.map((s) => s.selected.wallMs),
      0.5,
    ),
    selectedCpuP50: percentile(
      samples.map((s) => s.selected.cpuMs),
      0.5,
    ),
    maxProcessHighWaterMiB: Math.max(...samples.map((s) => s.initial.processHighWaterMiB)),
    initialReads: samples[0].initialReads,
    selectedReads: samples[0].selectedReads,
  };
}
if (process.argv[2] === "--worker") {
  const [, , , n, method, role] = process.argv;
  console.log(JSON.stringify(await worker(Number(n), method, role)));
} else {
  const results = [];
  for (const n of [300, 1000, 10000])
    for (const role of ["owner", "inventory"])
      for (const method of ["legacy", "graph"]) {
        const raw = execFileSync(
          process.execPath,
          ["--expose-gc", fileURLToPath(import.meta.url), "--worker", String(n), method, role],
          { encoding: "utf8", maxBuffer: 12 * 1024 * 1024, env: process.env },
        );
        results.push(JSON.parse(raw));
      }
  const comparisons = [];
  for (const n of [300, 1000, 10000])
    for (const role of ["owner", "inventory"]) {
      const old = results.find((r) => r.n === n && r.role === role && r.method === "legacy"),
        next = results.find((r) => r.n === n && r.role === role && r.method === "graph");
      const a = old.result,
        b = next.result;
      const equalStock =
        a.initial.totals.physical === b.initial.totals.physical &&
        a.initial.totals.reserved === b.initial.totals.reserved &&
        a.initial.totals.available === b.initial.totals.available;
      const exactOwner = role === "owner" && a.initial.complete && b.initial.complete;
      const rowParity = a.initial.pageHash === b.initial.pageHash,
        facetParity = a.initial.facetHash === b.initial.facetHash,
        exportParity = a.worksheetHash !== null && a.worksheetHash === b.worksheetHash;
      if (exactOwner) {
        assert(equalStock);
        assert.deepEqual(a.initial.totals, b.initial.totals);
        assert(rowParity, "Owner page identity mismatch");
        assert(facetParity);
        assert.equal(a.initial.breakdownHash, b.initial.breakdownHash);
        assert(exportParity, "Complete one-SKU Excel parity");
        assert.equal(a.mixed.matchedRecords, b.mixed.matchedRecords);
        assert.deepEqual(a.mixed.totals, b.mixed.totals);
        assert.equal(a.mixed.facetHash, b.mixed.facetHash);
        assert.equal(a.mixed.breakdownHash, b.mixed.breakdownHash);
        assert.equal(a.mixed.pageHash, b.mixed.pageHash);
      }
      if (n === 300 && role === "inventory") {
        assert(equalStock);
        assert(!("value" in b.initial.totals));
      }
      comparisons.push({
        n,
        role,
        legacyComplete: a.initial.complete,
        graphComplete: b.initial.complete,
        equalStock,
        rowParity,
        facetParity,
        exportParity,
        legacyFar: a.far.matchedRecords,
        graphFar: b.far.matchedRecords,
        mixedLegacy: a.mixed.matchedRecords,
        mixedGraph: b.mixed.matchedRecords,
        legacy: summarize(old),
        graph: summarize(next),
      });
    }
  console.log(
    JSON.stringify(
      {
        scope:
          "Synthetic exact TS source; indexed fixture adapter, no DB/HTTP/browser. Legacy JSON decode + full load; Graph internal logical JSON bytes (not network), projected page response bytes. Timing includes accounting serialization and JS adapter; process RSS high-water includes fixture and warmup. 5 samples default p95 empirical, not production. Inventory-only legacy public fallback differs from intentionally masked reader. Excel only complete selected one-SKU, no full export endpoint.",
        sourceCommit,
        versions,
        node: process.version,
        typescript: ts.version,
        cpu: cpus()[0]?.model,
        sourceMode: supplied ? "verified connector file" : "git show",
        sampleCount,
        executedUtc: new Date().toISOString(),
        comparisons,
        results,
      },
      null,
      2,
    ),
  );
}
