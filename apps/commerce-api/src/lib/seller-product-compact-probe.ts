/** AG-353 isolated product read diagnostic; not an HTTP route or runtime reader. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseProductPage, projectProductPage } from "./seller-product-page";
import type { ProductPageScope, ProductPageSource } from "./seller-product-page";
import { productSqlBindings, productSqlCompact } from "./seller-product-sql-probe";
import { assertDisposableProductSqlEnv, seedTemp } from "./seller-product-sql-bench";

type Row = Record<string, unknown>;
type Product = ProductPageSource["products"][number];
type Commercial = ProductPageSource["commercial"][number];
type VariantFact = ProductPageSource["variants"][number];
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
type Db = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const str = (v: unknown) => {
  assert(typeof v === "string" && v.length > 0);
  return v;
};
const opt = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : undefined);
const order = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const rows = (v: unknown): Row[] => {
  assert(Array.isArray(v));
  assert(v.every((row) => row && typeof row === "object" && !Array.isArray(row)));
  return v as Row[];
};
const date = (v: unknown) =>
  v === undefined || v === null ? undefined : new Date(v as string | Date).toISOString();
type CompactVariant = {
  id: string;
  title?: string;
  masterSku?: string;
  ownSku?: string;
  offerCount: number;
};
export type Compact = {
  id: string;
  title: string;
  status: string;
  created_at?: string;
  archived: boolean;
  authored: boolean;
  variants: CompactVariant[];
  categories: { id: string; name: string }[];
};
function unique<T extends { id: string }>(list: T[]) {
  assert.equal(new Set(list.map((r) => r.id)).size, list.length, "Duplicate compact identity");
  return list.sort(order);
}
function canonical(r: Row): Compact {
  assert(typeof r.archived === "boolean" && typeof r.authored === "boolean");
  return {
    id: str(r.id),
    title: str(r.title),
    status: str(r.status),
    created_at: date(r.created_at),
    archived: r.archived,
    authored: r.authored,
    variants: unique(
      rows(r.variants).map((v) => {
        const offerCount = Number(v.offerCount);
        assert(
          Number.isSafeInteger(offerCount) && offerCount >= 0 && offerCount < 2,
          "Ambiguous offer for exact seller variant",
        );
        assert(r.authored || !opt(v.masterSku), "Master SKU outside proven authorship");
        assert(offerCount === 1 || !opt(v.ownSku));
        return {
          id: str(v.id),
          title: opt(v.title),
          masterSku: opt(v.masterSku),
          ownSku: opt(v.ownSku),
          offerCount,
        };
      }),
    ),
    categories: unique(rows(r.categories).map((c) => ({ id: str(c.id), name: str(c.name) }))),
  };
}
const tuples = (value: unknown, length: number): unknown[][] => {
  assert(
    Array.isArray(value) && value.every((row) => Array.isArray(row) && row.length === length),
    "Malformed compact tuple",
  );
  return value as unknown[][];
};
export function projectCompactSqlRows(input: Row[], cap: number) {
  const count = input.length ? Number(input[0]?.total) : 0;
  assert(Number.isSafeInteger(count) && count >= 0);
  assert(input.every((r) => Number(r.total) === count));
  assert(count <= cap && input.length === count, "Compact diagnostic cap exceeded");
  return {
    data: unique(
      input.map((r) =>
        canonical({
          ...r,
          variants: tuples(r.variants, 5).map(([id, title, masterSku, ownSku, offerCount]) => ({
            id,
            title,
            masterSku,
            ownSku,
            offerCount,
          })),
          categories: tuples(r.categories, 2).map(([id, name]) => ({ id, name })),
        }),
      ),
    ),
    count,
  };
}
export async function readCompactProductSql(db: Db, seller: string, cap = 1000) {
  // Guard direct SQL use even if this diagnostic is imported by another script.
  assert.equal(process.env.AGESTYLES_PRODUCT_COMPACT_PROBE, "true");
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, "http://127.0.0.1:19081");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "15472");
  assert.equal(url.pathname, "/agestyles_mercur_lab");
  assert(Number.isSafeInteger(cap) && cap >= 1 && cap <= 1000);
  const binding = {
    ...(await productSqlBindings(seller, parseProductPage({}))),
    compactLimit: cap + 1,
  };
  const started = performance.now();
  const result = await db.transaction(async (tx) => {
    // No session/global tuning. On commit/rollback this local setting must disappear.
    await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await tx.raw("SET LOCAL statement_timeout = '10000ms'");
    const before = await tx.raw("select current_setting('jit') as jit, pg_backend_pid() as pid");
    await tx.raw("SET LOCAL jit = off");
    const local = await tx.raw("select current_setting('jit') as jit");
    assert.equal(local.rows[0]?.jit, "off");
    const query = await tx.raw(productSqlCompact(), binding);
    return {
      ...projectCompactSqlRows(query.rows, cap),
      originalJit: before.rows[0]?.jit,
      backendPid: before.rows[0]?.pid,
      bytes: Buffer.byteLength(JSON.stringify(query.rows)),
    };
  });
  const elapsedMs = performance.now() - started;
  const after = await db.raw("select current_setting('jit') as jit, pg_backend_pid() as pid");
  const sameBackend = after.rows[0]?.pid === result.backendPid;
  if (sameBackend)
    assert.equal(after.rows[0]?.jit, result.originalJit, "JIT setting leaked beyond transaction");
  return {
    data: result.data,
    count: result.count,
    originalJit: result.originalJit,
    bytes: result.bytes,
    elapsedMs,
    restoration: { sameBackend, jit: after.rows[0]?.jit },
  };
}
/** Reference uses exact independent Graph rows and the existing author/own-offer relation. */
export function graphCompactReference(graph: Row[], own: Row[], authors: Row[], seller: string) {
  assert(
    own.every((o) => o.seller_id === seller),
    "Foreign seller offer from source",
  );
  const byProduct = new Map<unknown, Row[]>();
  for (const a of authors) {
    const list = byProduct.get(a.product_id) ?? [];
    list.push(a);
    byProduct.set(a.product_id, list);
  }
  const byOfferVariant = new Map<unknown, Map<unknown, Row[]>>();
  for (const o of own) {
    const variants = byOfferVariant.get(o.product_id) ?? new Map<unknown, Row[]>();
    const list = variants.get(o.variant_id) ?? [];
    list.push(o);
    variants.set(o.variant_id, list);
    byOfferVariant.set(o.product_id, variants);
  }
  return unique(
    graph.map((p) => {
      const id = str(p.id);
      const created = byProduct.get(id) ?? [];
      const authored =
        created.length > 0 &&
        created.every((a) => (a.product_change as Row | undefined)?.created_by === seller);
      return canonical({
        id,
        title: p.title,
        status: p.status,
        created_at: p.created_at,
        archived:
          p.status === "draft" && Boolean((p.metadata as Row | undefined)?.agestyles_archived_at),
        authored,
        variants: rows(p.variants ?? []).map((v) => {
          const matches = byOfferVariant.get(id)?.get(v.id) ?? [];
          return {
            id: v.id,
            title: v.title,
            masterSku: authored ? v.sku : null,
            ownSku: matches.length === 1 ? matches[0]?.sku : null,
            offerCount: matches.length,
          };
        }),
        categories: p.categories ?? [],
      });
    }),
  );
}
function structure(data: Compact[]): Product[] {
  return data.map((p) => ({
    id: p.id,
    title: p.title,
    status: p.status,
    created_at: p.created_at,
    metadata: p.archived ? { agestyles_archived_at: true } : undefined,
    categories: p.categories,
    variants: p.variants.map((v) => ({ id: v.id, title: v.title, sku: v.masterSku })),
  }));
}
function factsFor(data: Compact[], seller: string, variants: VariantFact[]) {
  const supplied = new Map(variants.map((v) => [v.variantId, v]));
  assert.equal(supplied.size, variants.length);
  const result: VariantFact[] = [];
  for (const p of data)
    for (const v of p.variants) {
      const fact = supplied.get(v.id);
      if (fact) {
        assert(
          fact.sellerId === seller && fact.productId === p.id,
          "Commercial fact identity mismatch",
        );
        supplied.delete(v.id);
      }
      // A missing authoritative commercial read is unknown, never zero.
      result.push({
        sellerId: seller,
        productId: p.id,
        variantId: v.id,
        sku: v.ownSku,
        available: fact?.available ?? null,
        publicPrice: fact?.publicPrice,
      });
    }
  assert.equal(supplied.size, 0, "Commercial facts outside compact scope");
  return result;
}
/** Exact shared JS search/facets/order over compact rows; not yet the production commercial reader.
 * Explicit role mask and completeness, independent Graph comparison first.
 */
export async function projectCompactDiagnostic(
  data: Compact[],
  seller: string,
  query: Row,
  variants: VariantFact[],
  commercial: Commercial[],
  rights: Pick<ProductPageScope, "products" | "offers" | "inventory">,
) {
  const scope: ProductPageScope = {
    sellerId: seller,
    memberId: "verified-lab-member",
    permissionsEnforced: true,
    ...rights,
    visibleProductIds: new Set(data.map((p) => p.id)),
    masterSkuVerifiedIds: new Set(data.filter((p) => p.authored).map((p) => p.id)),
  };
  return projectProductPage(scope, query, {
    products: structure(data),
    variants: factsFor(data, seller, variants),
    commercial,
    complete: true,
  });
}
export async function verifyCompactAgainstGraph(
  db: Db,
  seller: string,
  graph: Row[],
  own: Row[],
  authors: Row[],
  input?: CommercialInput,
) {
  const expected = graphCompactReference(graph, own, authors, seller);
  const actual = await readCompactProductSql(db, seller);
  assert.deepEqual(actual.data, expected, "Compact SQL differs from independent Graph");
  const rights = { products: "manage", offers: "none", inventory: "none" } as const;
  const report: Row[] = [];
  for (const query of [
    {},
    { q: "Talla M pullover" },
    { status: "draft" },
    { status: "published" },
    { status: "archived" },
    { sort: "name" },
    { sort: "new" },
    { offset: "1", limit: "2" },
    { q: opt(own[0]?.sku) ?? "" },
  ]) {
    const before = await projectCompactDiagnostic(expected, seller, query, [], [], rights);
    const after = await projectCompactDiagnostic(actual.data, seller, query, [], [], rights);
    assert.deepEqual(after, before);
    report.push({
      queryKind: Object.keys(query),
      count: after.count,
      hash: hash(after),
      bytes: Buffer.byteLength(JSON.stringify(after)),
    });
  }
  const commercialReport: Row[] = [];
  if (input) {
    const started = performance.now();
    const facts = assembleCompactCommercial(actual.data, seller, input);
    const oracle = assembleCompactCommercial(expected, seller, input);
    assert.deepEqual(facts, oracle);
    const full = { products: "manage", offers: "manage", inventory: "manage" } as const;
    for (const query of projectionQueries) {
      const a = await projectCompactDiagnostic(
        actual.data,
        seller,
        query,
        facts.variants,
        facts.commercial,
        full,
      );
      const b = await projectCompactDiagnostic(
        expected,
        seller,
        query,
        oracle.variants,
        oracle.commercial,
        full,
      );
      assert.deepEqual(a, b);
      commercialReport.push({
        query,
        count: a.count,
        hash: hash(a),
        pageBytes: Buffer.byteLength(JSON.stringify(a)),
      });
    }
    commercialReport.push({
      projectionBothMs: performance.now() - started,
      publicCount: input.publicRows.length,
      privateCount: input.privateRows.length,
      currency: input.currency,
      unknownVariantCount: facts.variants.filter((v) => v.available === null).length,
      legacy: verifyLegacyCommercialParity(actual.data, input, facts),
    });
  }
  return {
    count: actual.count,
    sqlBytes: actual.bytes,
    elapsedMs: actual.elapsedMs,
    originalJit: actual.originalJit,
    restoration: actual.restoration,
    compactHash: hash(actual.data),
    graphBytes: Buffer.byteLength(JSON.stringify(graph)),
    report,
    commercialReport,
  };
}

/** Assembly from explicitly selected-region public offer results and the authenticated seller's
 * private discounts response. No pricing rules duplicated: values are Medusa computed amounts.
 * Candidate uses known variant facts only; a draft without offer must have separate exact item
 * identity proof (provided by caller). Not a network or runtime adapter.
 */
type CommercialInput = {
  publicRows: Row[];
  privateRows: Row[];
  sales: Row[];
  ownGraph: Row[];
  nativeDraftVariantIds: ReadonlySet<string>;
  currency: string;
  complete: boolean;
};
export function assembleCompactCommercial(data: Compact[], seller: string, input: CommercialInput) {
  assert(input.complete, "Incomplete commercial source");
  assert(/^[a-z]{3}$/.test(input.currency));
  const productByVariant = new Map<string, string>();
  const compactByVariant = new Map<string, CompactVariant>();
  for (const product of data)
    for (const v of product.variants) {
      assert(!productByVariant.has(v.id));
      productByVariant.set(v.id, product.id);
      compactByVariant.set(v.id, v);
    }
  const own = new Map<string, Row>();
  for (const o of input.ownGraph) {
    assert(o.seller_id === seller);
    const v = opt(o.variant_id);
    if (!v || productByVariant.get(v) !== o.product_id) continue;
    assert(!own.has(v), "Duplicate exact own offer");
    assert.equal(opt(o.sku), compactByVariant.get(v)?.ownSku, "Own Graph SKU mismatch");
    own.set(v, o);
  }
  const pub = new Map<string, Row>();
  for (const o of input.publicRows) {
    assert(o.seller_id === seller, "Foreign public seller");
    const v = str(o.variant_id);
    assert(
      productByVariant.get(v) === o.product_id && own.get(v)?.id === o.id,
      "Public offer identity mismatch",
    );
    assert(!pub.has(v), "Ambiguous public offer");
    assert.equal(opt(o.sku), compactByVariant.get(v)?.ownSku, "Public offer SKU mismatch");
    pub.set(v, o);
  }
  const priv = new Map<string, Row>();
  for (const o of input.privateRows) {
    const v = str(o.variant_id);
    if (!productByVariant.has(v)) continue; // not visible for this reader
    assert(productByVariant.get(v) === o.product_id, "Private variant identity mismatch");
    assert(
      own.has(v) || input.nativeDraftVariantIds.has(v),
      "Native draft stock not independently verified",
    );
    assert(!priv.has(v), "Duplicate private variant");
    if (own.has(v))
      assert.equal(opt(o.sku), compactByVariant.get(v)?.ownSku, "Private offer SKU mismatch");
    priv.set(v, o);
  }
  for (const v of own.keys()) assert(priv.has(v), "Private offer missing");
  const amount = (v: unknown) => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    assert(Number.isFinite(n) && n >= 0);
    return n;
  };
  const units = (v: unknown) => {
    const n = amount(v);
    assert(n === null || Number.isSafeInteger(n));
    return n;
  };
  const saleMap = new Map<string, NonNullable<Commercial["sale"]>>();
  const visibleProductIds = new Set(data.map((p) => p.id));
  const ownProductIds = new Set([...own.values()].map((o) => o.product_id));
  for (const r of input.sales) {
    const id = str(r.product_id);
    if (!visibleProductIds.has(id)) continue;
    assert(ownProductIds.has(id), "Sale has no verified seller offer");
    const ends_at = date(r.ends_at);
    assert(ends_at);
    // The private endpoint's order currently decides the badge for multiple variants.
    // Do not silently invent a tie-break; retain its exact last value.
    saleMap.set(id, { ends_at, starts_at: date(r.starts_at) });
  }
  const variantFacts: VariantFact[] = [],
    commercial: Commercial[] = [];
  for (const p of data) {
    const publicAmounts: { amount: number; currency_code: string }[] = [];
    const privateAmounts: { amount: number; currency_code: string }[] = [];
    let publicStockKnown = false;
    for (const v of p.variants) {
      const o = pub.get(v.id),
        local = priv.get(v.id);
      const calc = o?.calculated_price as Row | undefined;
      const calculated = amount(calc?.calculated_amount);
      if (calc && calculated !== null) {
        assert(calc.currency_code === input.currency, "Public computed currency mismatch");
        publicAmounts.push({ amount: calculated, currency_code: input.currency });
      }
      const publicUnits = units(o?.inventory_quantity);
      publicStockKnown ||= publicUnits !== null;
      const localUnits = units(local?.available);
      const available = publicUnits ?? localUnits;
      const base = amount(local?.price);
      if (base !== null) {
        const currency = str(local?.currency_code);
        assert(/^[a-z]{3}$/.test(currency));
        privateAmounts.push({ amount: base, currency_code: currency });
      }
      if (o) assert(typeof o.in_stock === "boolean", "Public availability missing");
      variantFacts.push({
        sellerId: seller,
        productId: p.id,
        variantId: v.id,
        available,
        sku: v.ownSku,
        publicPrice:
          calc &&
          calculated !== null &&
          o?.in_stock === true &&
          input.currency === "usd" &&
          available !== null &&
          available > 0
            ? { amount: calculated, currency_code: "usd", from: false }
            : null,
      });
    }
    // Preserve legacy public-first fallback: a public stock fact alone suppresses private display price.
    const candidates = publicAmounts.length || publicStockKnown ? publicAmounts : privateAmounts;
    assert(new Set(candidates.map((r) => r.currency_code)).size <= 1, "Mixed display currency");
    const first = [...candidates].sort((a, b) => a.amount - b.amount)[0];
    commercial.push({
      sellerId: seller,
      productId: p.id,
      price: first ? { ...first, from: candidates.some((r) => r.amount !== first.amount) } : null,
      sale: saleMap.get(p.id) ?? null,
    });
  }
  return { variants: variantFacts, commercial };
}

/** Independent in-memory oracle for AG342's deterministic SQL fixture. Commercial values here
 * are synthetic inputs exercising projection semantics, never a Medusa price performance claim.
 */
export function compactFixture(n: number, seller: "A" | "B") {
  const graph: Row[] = [],
    ownGraph: Row[] = [],
    authors: Row[] = [],
    publicRows: Row[] = [],
    privateRows: Row[] = [],
    sales: Row[] = [];
  for (let g = 1; g <= n; g++) {
    if (g % 31 === 0) continue;
    const draft = g % 5 === 3 || g % 5 === 4;
    const ownDraft = (seller === "A" ? g % 5 === 3 : g % 5 === 4) && g % 19 !== 0 && g % 23 !== 0;
    const restricted = (g % 5 === 1 || g % 5 === 2) && g % 13 !== 0;
    const ownAssignment = seller === "A" ? g % 5 === 1 : g % 5 === 2;
    if (draft ? !ownDraft : restricted && !ownAssignment) continue;
    const id = "p" + g;
    const variants: Row[] = [];
    if (ownDraft) authors.push({ product_id: id, product_change: { created_by: seller } });
    const archived = g % 5 === 3 && g % 7 === 0;
    for (let j = 1; j <= 6; j++) {
      if (g % 37 === 0 && j === 6) continue;
      const variant = "v" + g + "-" + j;
      variants.push({
        id: variant,
        title: ["S", "M", "L", "XL", "XXL", "XXXL"][j - 1] + " / Azul",
        sku: "MASTER-" + g + "-" + j,
      });
      if (g % 41 === 0 && j === 5) continue;
      const offer = "o" + seller + g + "-" + j;
      const sku =
        seller === "B" && g === 5 && j === 1 ? "A-SKU-1-1" : seller + "-SKU-" + g + "-" + j;
      const base = g % 13 === 0 ? null : 10 + (g % 20) + j;
      const available =
        g % 17 === 0
          ? 0
          : g % 19 === 0
            ? j === 1
              ? 1
              : 0
            : (g + j) % 7 === 0
              ? null
              : (g + j) % 4;
      ownGraph.push({ id: offer, seller_id: seller, product_id: id, variant_id: variant, sku });
      privateRows.push({
        product_id: id,
        variant_id: variant,
        sku,
        price: base,
        currency_code: "usd",
        available,
      });
      if (!draft && base !== null)
        publicRows.push({
          id: offer,
          seller_id: seller,
          product_id: id,
          variant_id: variant,
          sku,
          calculated_price: {
            calculated_amount: base - (g % 11 === 0 ? 1 : 0),
            currency_code: "usd",
          },
          inventory_quantity: available,
          in_stock: available !== null && available > 0,
        });
    }
    graph.push({
      id,
      title: ["Pantalón", "Pantalones", "Camiseta", "Calzado"][g % 4] + " " + g,
      status: draft ? "draft" : "published",
      created_at: new Date(Date.UTC(2026, 0, 1) + g * 1000).toISOString(),
      metadata: archived ? { agestyles_archived_at: "2026-12-01" } : {},
      variants,
      categories: [
        { id: "cat" + (Math.floor(g / 4) % 2), name: Math.floor(g / 4) % 2 ? "Calzado" : "Ropa" },
      ],
    });
    if (g % 11 === 0 && g % 13 !== 0 && variants.length)
      sales.push({ product_id: id, starts_at: "2027-01-01", ends_at: "2027-02-01" });
  }
  return { graph, ownGraph, authors, publicRows, privateRows, sales };
}
export const projectionQueries: Row[] = [
  {},
  { q: "Talla M pullover" },
  { q: "A-SKU-1-1" },
  { q: "B-SKU" },
  { category: "cat0", kind: "pantalon", option: "l" },
  { status: "draft" },
  { status: "archived" },
  { status: "published" },
  { sort: "name" },
  { sort: "new" },
  { sort: "price" },
  { sort: "stock" },
  { stock: "out" },
  { stock: "low" },
  { stock: "unpriced" },
  { stock: "sale" },
  { offset: "40", limit: "40" },
  { option: "m", stock: "low", q: "camiseta" },
];
export async function verifySyntheticCompact(db: Db) {
  assertDisposableProductSqlEnv(process.env);
  assert.equal(process.env.AGESTYLES_PRODUCT_COMPACT_PROBE, "true");
  const report: Row[] = [];
  for (const n of [300, 1000])
    await db.transaction(async (tx) => {
      await seedTemp(tx, n);
      await tx.raw("SET LOCAL jit=off");
      for (const seller of ["A", "B"] as const) {
        const fixture = compactFixture(n, seller);
        const expected = graphCompactReference(
          fixture.graph,
          fixture.ownGraph,
          fixture.authors,
          seller,
        );
        const bindings = {
          ...(await productSqlBindings(seller, parseProductPage({}))),
          compactLimit: 1001,
        };
        const t0 = performance.now();
        const query = await tx.raw(productSqlCompact("synthetic"), bindings);
        const actual = projectCompactSqlRows(query.rows, 1000);
        const sqlMs = performance.now() - t0;
        assert.deepEqual(actual.data, expected);
        const commercialInput = {
          ...fixture,
          currency: "usd",
          nativeDraftVariantIds: new Set<string>(),
          complete: true,
        };
        const facts = assembleCompactCommercial(actual.data, seller, commercialInput);
        const legacy = verifyLegacyCommercialParity(actual.data, commercialInput, facts);
        const rights = { products: "manage", offers: "manage", inventory: "manage" } as const;
        const t1 = performance.now();
        const output: Row[] = [];
        for (const query of projectionQueries) {
          const a = await projectCompactDiagnostic(
            actual.data,
            seller,
            query,
            facts.variants,
            facts.commercial,
            rights,
          );
          const b = await projectCompactDiagnostic(
            expected,
            seller,
            query,
            facts.variants,
            facts.commercial,
            rights,
          );
          assert.deepEqual(a, b);
          output.push({
            query,
            count: a.count,
            hash: hash(a),
            pageBytes: Buffer.byteLength(JSON.stringify(a)),
          });
        }
        for (const stock of ["out", "low", "unpriced", "sale"])
          assert(
            output.some((r) => (r.query as Row).stock === stock && Number(r.count) > 0),
            "Non-empty synthetic stock facet must be exercised",
          );
        const projectionBothMs = performance.now() - t1;
        report.push({
          n,
          seller,
          count: actual.count,
          sqlMs,
          projectionBothMs,
          legacy,
          sqlBytes: Buffer.byteLength(JSON.stringify(query.rows)),
          sourceGraphBytes: Buffer.byteLength(JSON.stringify(fixture.graph)),
          sourcePublicBytes: Buffer.byteLength(JSON.stringify(fixture.publicRows)),
          sourcePrivateBytes: Buffer.byteLength(JSON.stringify(fixture.privateRows)),
          queries: output,
        });
      }
    });
  return report;
}

/** Independent oracle of the existing Negocio addStoreOffers aggregation.
 * Only difference allowed: incomplete sibling stock is unknown rather than a partial-total number.
 * No claim of pricing-engine equivalence: uses same authoritative computed input.
 */
export function verifyLegacyCommercialParity(
  data: Compact[],
  input: CommercialInput,
  facts: ReturnType<typeof assembleCompactCommercial>,
) {
  type P = { amount: number; currency_code: string; from: boolean };
  const legacyPrices = new Map<string, P>(),
    stock = new Map<string, number>(),
    variantStock = new Map<string, number>();
  const pids = new Set(data.map((p) => p.id));
  const addPrice = (id: string, amount: number, currency_code: string) => {
    const before = legacyPrices.get(id);
    if (!before) legacyPrices.set(id, { amount, currency_code, from: false });
    else if (amount !== before.amount)
      legacyPrices.set(id, {
        amount: Math.min(before.amount, amount),
        currency_code: amount < before.amount ? currency_code : before.currency_code,
        from: true,
      });
  };
  for (const o of input.publicRows) {
    const id = str(o.product_id),
      v = str(o.variant_id);
    if (o.inventory_quantity !== null && o.inventory_quantity !== undefined) {
      const qty = Number(o.inventory_quantity);
      stock.set(id, (stock.get(id) ?? 0) + qty);
      variantStock.set(v, (variantStock.get(v) ?? 0) + qty);
    }
    const price = o.calculated_price as Row | undefined;
    if (price?.calculated_amount != null)
      addPrice(id, Number(price.calculated_amount), str(price.currency_code));
  }
  const originallyPriced = new Set(legacyPrices.keys()),
    originallyStocked = new Set(stock.keys());
  for (const o of input.privateRows) {
    const id = str(o.product_id),
      v = str(o.variant_id);
    if (!pids.has(id)) continue;
    if (o.available != null && !variantStock.has(v)) {
      const qty = Number(o.available);
      variantStock.set(v, qty);
      stock.set(id, (stock.get(id) ?? 0) + qty);
    }
    if (originallyPriced.has(id) || originallyStocked.has(id) || o.price == null) continue;
    addPrice(id, Number(o.price), str(o.currency_code));
  }
  const factByVariant = new Map(facts.variants.map((v) => [v.variantId, v]));
  const commercialByProduct = new Map(facts.commercial.map((v) => [v.productId, v]));
  let exactPrices = 0,
    exactKnownStock = 0,
    unknownVsPartial = 0;
  for (const p of data) {
    assert.deepEqual(
      commercialByProduct.get(p.id)?.price,
      legacyPrices.get(p.id) ?? null,
      "Display price differs from legacy oracle",
    );
    exactPrices++;
    const observed = p.variants.map((v) => factByVariant.get(v.id)?.available ?? null);
    // Independent oracle also checks each known variant before aggregate.
    for (const [i, v] of p.variants.entries())
      assert.equal(
        observed[i],
        variantStock.get(v.id) ?? null,
        "Variant stock differs from legacy oracle",
      );
    if (observed.length > 0 && observed.every((v) => v !== null)) {
      assert.equal(
        observed.reduce<number>((a, v) => a + (v ?? 0), 0),
        stock.get(p.id),
      );
      exactKnownStock++;
    } else if (stock.has(p.id)) unknownVsPartial++;
  }
  return { exactPrices, exactKnownStock, unknownVsPartial };
}

/** Reusable verified compact input for diagnostic read sessions, not a runtime source. */
export function compactReadSource(
  data: Compact[],
  seller: string,
  variants: VariantFact[],
  commercial: Commercial[],
): ProductPageSource {
  return {
    products: structure(data),
    variants: factsFor(data, seller, variants),
    commercial,
    complete: true,
  };
}
