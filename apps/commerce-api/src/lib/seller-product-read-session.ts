/** AG-357 immutable diagnostic read session; no persistent server cache or route.
 * Version represents exact visible facts and authorized export inputs, not wall-clock.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseProductPage, prepareProductPageSource } from "./seller-product-page";
import type { ProductPageScope, ProductPageSource } from "./seller-product-page";
import {
  compactFixture,
  graphCompactReference,
  projectCompactSqlRows,
  assembleCompactCommercial,
  compactReadSource,
  projectCompactDiagnostic,
  projectionQueries,
  verifyLegacyCommercialParity,
  readCompactProductSql,
  type Compact,
} from "./seller-product-compact-probe";
import { productSqlBindings, productSqlCompact } from "./seller-product-sql-probe";
import { seedTemp, assertDisposableProductSqlEnv } from "./seller-product-sql-bench";
import { assertProductDirectEnv } from "./seller-product-direct-probe";
type Row = Record<string, unknown>;
type Rights = Pick<ProductPageScope, "products" | "offers" | "inventory">;
export type ProductReadIdentity = Rights & {
  sellerId: string;
  memberId: string;
  membershipId: string;
  regionId: string;
  currency: string;
  channelId: string;
  permissionsEnforced: boolean;
};
type Identity = ProductReadIdentity;
type ExportFact = {
  product_id: string;
  variant_id: string;
  sku: string | null;
  price: number | null;
  currency_code: string;
  available: number | null;
};
const right = (v: unknown) => v === "view" || v === "edit" || v === "manage";
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const str = (v: unknown) => {
  assert(typeof v === "string" && v.length > 0);
  return v;
};
const opt = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
const numberOrNull = (v: unknown, integer = false) => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  assert(Number.isFinite(n) && n >= 0 && (!integer || Number.isSafeInteger(n)));
  return n;
};
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export class ProductReadSessionError extends Error {
  readonly code: "forbidden" | "stale" | "invalid-source";
  constructor(code: "forbidden" | "stale" | "invalid-source", message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = "ProductReadSessionError";
  }
}
function verifiedIdentity(i: Identity) {
  if (!i.permissionsEnforced || !right(i.products)) throw new ProductReadSessionError("forbidden");
  for (const v of [i.sellerId, i.memberId, i.membershipId, i.regionId, i.channelId]) str(v);
  assert(/^[a-z]{3}$/.test(i.currency));
  for (const r of [i.products, i.offers, i.inventory]) assert(right(r) || r === "none");
  // Stable explicit fields: no token, caller-provided arbitrary props or hidden role data.
  return {
    sellerId: i.sellerId,
    memberId: i.memberId,
    membershipId: i.membershipId,
    regionId: i.regionId,
    currency: i.currency,
    channelId: i.channelId,
    permissionsEnforced: true as const,
    products: i.products,
    offers: i.offers,
    inventory: i.inventory,
  };
}
export function createProductReadSession(input: {
  identity: Identity;
  scope: ProductPageScope;
  source: ProductPageSource;
  exportFacts?: Row[];
  observedAt?: number;
}) {
  const started = performance.now(),
    identity = verifiedIdentity(input.identity),
    { source } = input;
  if (
    input.scope.sellerId !== identity.sellerId ||
    input.scope.memberId !== identity.memberId ||
    !input.scope.permissionsEnforced ||
    input.scope.products !== identity.products ||
    input.scope.offers !== identity.offers ||
    input.scope.inventory !== identity.inventory
  )
    throw new ProductReadSessionError("forbidden", "Scope does not match verified identity");
  const canPrice = right(identity.offers),
    canStock = right(identity.inventory);
  assert(
    source.products.length <= 20000 &&
      source.variants.length <= 120000 &&
      source.commercial.length <= 20000 &&
      (input.exportFacts?.length ?? 0) <= 120000,
  );
  const visible = [...input.scope.visibleProductIds].sort(),
    visibleSet = new Set(visible);
  assert(visible.length <= 20000);
  const authors = [...input.scope.masterSkuVerifiedIds].filter((id) => visibleSet.has(id)).sort(),
    authorSet = new Set(authors);
  const variantOwner = new Map<string, string>();
  const products = source.products
    .filter((p) => visibleSet.has(p.id))
    .map((p) => {
      const variants = (p.variants ?? [])
        .map((v) => {
          if (variantOwner.has(v.id))
            throw new ProductReadSessionError("invalid-source", "Duplicate variant");
          variantOwner.set(v.id, p.id);
          return { id: v.id, title: v.title, sku: authorSet.has(p.id) ? opt(v.sku) : null };
        })
        .sort(byId);
      return {
        id: p.id,
        title: p.title,
        status: p.status,
        created_at: p.created_at,
        thumbnail: p.thumbnail,
        metadata: p.metadata?.agestyles_archived_at ? { agestyles_archived_at: true } : undefined,
        categories: (p.categories ?? []).map((c) => ({ id: c.id, name: c.name })).sort(byId),
        variants,
      };
    })
    .sort(byId);
  if (
    new Set(products.map((p) => p.id)).size !== products.length ||
    (source.complete && products.length !== visible.length)
  )
    throw new ProductReadSessionError("invalid-source", "Incomplete/duplicate product identity");
  const seenVariants = new Set<string>();
  const variants = source.variants
    .filter(
      (v) => v.sellerId === identity.sellerId && variantOwner.get(v.variantId) === v.productId,
    )
    .map((v) => {
      assert(!seenVariants.has(v.variantId));
      seenVariants.add(v.variantId);
      return {
        sellerId: identity.sellerId,
        productId: v.productId,
        variantId: v.variantId,
        sku: opt(v.sku),
        available: canStock ? v.available : null,
        publicPrice:
          canPrice && canStock && v.publicPrice
            ? {
                amount: v.publicPrice.amount,
                currency_code: v.publicPrice.currency_code,
                from: v.publicPrice.from,
              }
            : null,
      };
    })
    .sort((a, b) => (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0));
  const commercial = canPrice
    ? source.commercial
        .filter((f) => f.sellerId === identity.sellerId && visibleSet.has(f.productId))
        .map((f) => ({
          sellerId: identity.sellerId,
          productId: f.productId,
          price: f.price
            ? { amount: f.price.amount, currency_code: f.price.currency_code, from: f.price.from }
            : null,
          sale: f.sale ? { starts_at: f.sale.starts_at, ends_at: f.sale.ends_at } : null,
        }))
        .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0))
    : [];
  assert.equal(new Set(commercial.map((f) => f.productId)).size, commercial.length);
  const privateFacts: ExportFact[] = [];
  if (canPrice && canStock) {
    const seen = new Set<string>();
    for (const r of input.exportFacts ?? []) {
      const v = opt(r.variant_id),
        p = opt(r.product_id);
      if (!v || !p || variantOwner.get(v) !== p) continue;
      assert(!seen.has(v), "Duplicate private export variant");
      seen.add(v);
      const currency_code = str(r.currency_code);
      assert(/^[a-z]{3}$/.test(currency_code));
      privateFacts.push({
        product_id: p,
        variant_id: v,
        sku: opt(r.sku),
        price: numberOrNull(r.price),
        currency_code,
        available: numberOrNull(r.available, true),
      });
    }
    privateFacts.sort((a, b) =>
      a.variant_id < b.variant_id ? -1 : a.variant_id > b.variant_id ? 1 : 0,
    );
  }
  const compactSource: ProductPageSource = {
    products,
    variants,
    commercial,
    complete: source.complete,
    partialReason: source.partialReason,
  };
  const scope: ProductPageScope = {
    sellerId: identity.sellerId,
    memberId: identity.memberId,
    permissionsEnforced: true,
    products: identity.products,
    offers: identity.offers,
    inventory: identity.inventory,
    visibleProductIds: visibleSet,
    masterSkuVerifiedIds: authorSet,
  };
  const exportAvailable = canPrice && canStock && input.exportFacts !== undefined;
  const version = hash({
    identity,
    visible,
    authors,
    source: compactSource,
    privateFacts,
    exportAvailable,
  });
  const observedAt = new Date(input.observedAt ?? Date.now()).toISOString();
  const sourceBytes = Buffer.byteLength(JSON.stringify({ source: compactSource, privateFacts }));
  const buildMs = performance.now() - started;
  let prepared: ReturnType<typeof prepareProductPageSource> | undefined;
  let prepareMs = 0;
  const ready = () =>
    (prepared ??= (async () => {
      const start = performance.now();
      const p = await prepareProductPageSource(scope, compactSource);
      prepareMs = performance.now() - start;
      return p;
    })());
  const authorize = (caller: Identity, expectedVersion: string | undefined, mustMatch: boolean) => {
    if (hash(verifiedIdentity(caller)) !== hash(identity))
      throw new ProductReadSessionError("forbidden");
    if (
      (mustMatch && !expectedVersion) ||
      (expectedVersion !== undefined && expectedVersion !== version)
    )
      throw new ProductReadSessionError("stale", "Source changed; refresh first page");
  };
  return {
    version,
    observedAt,
    sourceBytes,
    buildMs,
    get prepareMs() {
      return prepareMs;
    },
    async page(caller: Identity, query: Row, expectedVersion?: string) {
      const parsed = parseProductPage(query);
      authorize(caller, expectedVersion, parsed.offset > 0);
      const page = structuredClone((await ready()).page(query));
      return { version, observedAt, page };
    },
    async selectExport(
      caller: Identity,
      query: Row,
      expectedVersion: string,
      selectedIds?: readonly string[],
    ) {
      authorize(caller, expectedVersion, true);
      if (!canPrice || !canStock) throw new ProductReadSessionError("forbidden");
      if (!source.complete || input.exportFacts === undefined)
        throw new ProductReadSessionError("invalid-source", "Exact private export source required");
      const projection = structuredClone((await ready()).export(query, selectedIds));
      const ids = new Set(projection.rows.map((r) => r.product.id));
      const facts = privateFacts.filter((r) => ids.has(r.product_id)).map((r) => ({ ...r }));
      return { version, observedAt, rows: projection.rows, privateFacts: facts };
    },
    async selectCatalogueExport(caller: Identity, expectedVersion: string) {
      authorize(caller, expectedVersion, true);
      if (!canPrice || !canStock) throw new ProductReadSessionError("forbidden");
      if (!source.complete || input.exportFacts === undefined)
        throw new ProductReadSessionError("invalid-source", "Exact whole catalogue required");
      const p = await ready();
      const rows = structuredClone([
        ...p.export({}).rows,
        ...p.export({ status: "archived" }).rows,
      ]).sort((a, b) => byId(a.product, b.product));
      assert.equal(
        rows.length,
        products.length,
        "Catalogue export must include archived and active products",
      );
      return { version, observedAt, rows, privateFacts: privateFacts.map((r) => ({ ...r })) };
    },
  };
}
/** Hydration is only for IDs already authorized by the versioned page; exact set. */
export async function hydrateProductPage<T extends { product: { id: string } }>(
  page: T[],
  read: (ids: string[]) => Promise<Row[]>,
) {
  const ids = page.map((r) => r.product.id);
  assert(ids.length <= 40 && new Set(ids).size === ids.length);
  if (!ids.length) return [];
  const hydrated = await read(ids);
  const by = new Map<string, Row>();
  const expected = new Set(ids);
  for (const row of hydrated) {
    const id = str(row.id);
    assert(expected.has(id) && !by.has(id), "Unexpected/duplicate page hydration");
    by.set(id, row);
  }
  assert.equal(by.size, ids.length, "Missing page hydration");
  return page.map((row) => ({
    ...row,
    product: { ...row.product, thumbnail: opt(by.get(row.product.id)?.thumbnail) },
  }));
}
/** Export hydration separately reads exact selected product/variant identities and structured options.
 * Private USD price/units are never replaced by public calculated sale amounts.
 */
export async function hydrateProductExport(
  selection: {
    rows: {
      product: {
        id: string;
        title: string;
        variants?: { id: string; title?: string; sku?: string | null }[];
      };
    }[];
    privateFacts: ExportFact[];
  },
  read: (ids: string[]) => Promise<Row[]>,
) {
  const ids = selection.rows.map((r) => r.product.id);
  const expected = new Map(selection.rows.map((r) => [r.product.id, r.product]));
  assert.equal(expected.size, ids.length);
  const products: Row[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100),
      allowed = new Set(batch);
    const found = new Map<string, Row>();
    for (const row of await read(batch)) {
      const id = str(row.id);
      assert(allowed.has(id) && !found.has(id), "Foreign/duplicate export hydration");
      const product = expected.get(id)!;
      if (row.title !== product.title)
        throw new ProductReadSessionError("stale", "Export product changed during hydration");
      const variants = new Map((product.variants ?? []).map((v) => [v.id, v]));
      assert(Array.isArray(row.variants));
      const seen = new Set<string>();
      const projected = (row.variants as Row[]).map((v) => {
        const vid = str(v.id);
        assert(variants.has(vid) && !seen.has(vid), "Foreign/duplicate export variant");
        seen.add(vid);
        const options = (Array.isArray(v.options) ? (v.options as Row[]) : []).map((o) => ({
          value: opt(o.value) ?? "",
          option: { title: opt((o.option as Row | undefined)?.title) },
        }));
        const expectedVariant = variants.get(vid)!;
        if ((opt(v.title) ?? "") !== (opt(expectedVariant.title) ?? ""))
          throw new ProductReadSessionError("stale", "Export variant changed during hydration");
        return { id: vid, title: opt(v.title) ?? "", sku: expectedVariant.sku ?? null, options };
      });
      assert.equal(seen.size, variants.size, "Incomplete export variant hydration");
      found.set(id, {
        id,
        title: opt(row.title) ?? "",
        description: opt(row.description) ?? "",
        variants: projected,
      });
    }
    assert.equal(found.size, batch.length, "Missing export product");
    for (const id of batch) products.push(found.get(id)!);
  }
  return { products, offers: selection.privateFacts.map((v) => ({ ...v })) };
}

type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
type Db = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export function compactSessionScope(data: Compact[], identity: Identity): ProductPageScope {
  return {
    sellerId: identity.sellerId,
    memberId: identity.memberId,
    permissionsEnforced: identity.permissionsEnforced,
    products: identity.products,
    offers: identity.offers,
    inventory: identity.inventory,
    visibleProductIds: new Set(data.map((p) => p.id)),
    masterSkuVerifiedIds: new Set(data.filter((p) => p.authored).map((p) => p.id)),
  };
}
/** Real SQL temp scale with synthetic commercial inputs; no actual pricing engine timing.
 * Measure source, assembler, version/session build and all queries separately.
 */
export async function verifyProductReadSessionScale(db: Db) {
  assertProductDirectEnv(process.env);
  assertDisposableProductSqlEnv(process.env);
  const evidence: Row[] = [];
  for (const n of [300, 1000, 10000])
    await db.transaction(async (tx) => {
      await seedTemp(tx, n);
      await tx.raw("SET LOCAL jit = off");
      for (const seller of ["A", "B"] as const) {
        const fixture = compactFixture(n, seller);
        const ref = graphCompactReference(fixture.graph, fixture.ownGraph, fixture.authors, seller);
        const memory = () => {
          const m = process.memoryUsage();
          return { rss: m.rss, heapUsed: m.heapUsed, external: m.external };
        };
        const beforeSql = memory();
        const t0 = performance.now();
        const query = await tx.raw(productSqlCompact("synthetic"), {
          ...(await productSqlBindings(seller, parseProductPage({}))),
          compactLimit: 10001,
        });
        const actual = projectCompactSqlRows(query.rows, 10000);
        const sqlMs = performance.now() - t0;
        const afterSql = memory();
        assert.deepEqual(actual.data, ref);
        const t1 = performance.now();
        const commercialInput = {
          ...fixture,
          currency: "usd",
          nativeDraftVariantIds: new Set<string>(),
          complete: true,
        };
        const facts = assembleCompactCommercial(actual.data, seller, commercialInput);
        const factsMs = performance.now() - t1;
        const afterFacts = memory();
        const identity: Identity = {
          sellerId: seller,
          memberId: "lab-member-" + seller,
          membershipId: "lab-link-" + seller,
          regionId: "lab-usd",
          currency: "usd",
          channelId: "lab-channel",
          permissionsEnforced: true,
          products: "manage",
          offers: "manage",
          inventory: "manage",
        };
        const source = compactReadSource(actual.data, seller, facts.variants, facts.commercial);
        const session = createProductReadSession({
          identity,
          scope: compactSessionScope(actual.data, identity),
          source,
          exportFacts: fixture.privateRows,
          observedAt: 0,
        });
        const afterSessionBuild = memory();
        const samples: Row[] = [];
        for (const q of projectionQueries) {
          const start = performance.now();
          const projected = await session.page(identity, q, session.version);
          const ms = performance.now() - start;
          const oracle = await projectCompactDiagnostic(
            ref,
            seller,
            q,
            facts.variants,
            facts.commercial,
            identity,
          );
          assert.deepEqual(projected.page, oracle);
          samples.push({
            query: q,
            count: projected.page.count,
            hash: hash(projected.page),
            ms,
            pageBytes: Buffer.byteLength(JSON.stringify(projected.page)),
          });
        }
        const afterQueries = memory();
        const first = await session.page(identity, {}, session.version);
        assert(first.page.count !== null);
        const lastOffset = Math.max(0, Math.floor((first.page.count - 1) / 40) * 40);
        const last = await session.page(identity, { offset: String(lastOffset) }, session.version);
        const exportStarted = performance.now();
        const selected = await session.selectExport(identity, {}, session.version);
        const exportMs = performance.now() - exportStarted;
        const catalogue = await session.selectCatalogueExport(identity, session.version);
        const afterExport = memory();
        assert.equal(catalogue.rows.length, actual.count);
        assert.equal(selected.rows.length, first.page.count);
        assert.equal(new Set(selected.rows.map((r) => r.product.id)).size, selected.rows.length);
        assert.deepEqual(selected.rows.slice(0, first.page.rows.length), first.page.rows);
        assert.deepEqual(selected.rows.slice(lastOffset), last.page.rows);
        const selectedIds = first.page.rows.slice(0, 2).map((r) => r.product.id);
        const two = await session.selectExport(identity, {}, session.version, selectedIds);
        assert.deepEqual(
          two.rows.map((r) => r.product.id),
          selectedIds,
        );
        const selectionSet = new Set(selectedIds);
        assert(two.privateFacts.every((r) => selectionSet.has(r.product_id)));
        const legacy = verifyLegacyCommercialParity(actual.data, commercialInput, facts);
        // Stable same source version regardless observation time; changed facts/identity require refresh.
        const same = createProductReadSession({
          identity,
          scope: compactSessionScope(actual.data, identity),
          source,
          exportFacts: fixture.privateRows,
        });
        assert.equal(same.version, session.version);
        const changedSource: ProductPageSource = {
          ...source,
          products: source.products.map((p, i) =>
            i === 0 ? { ...p, title: p.title + " updated" } : p,
          ),
        };
        const changed = createProductReadSession({
          identity,
          scope: compactSessionScope(actual.data, identity),
          source: changedSource,
          exportFacts: fixture.privateRows,
        });
        assert.notEqual(changed.version, session.version);
        await assert.rejects(changed.page(identity, { offset: "40" }, session.version), {
          code: "stale",
        });
        await assert.rejects(
          session.page({ ...identity, memberId: "foreign" }, {}, session.version),
          { code: "forbidden" },
        );
        evidence.push({
          n,
          seller,
          visible: actual.count,
          sqlMs,
          sqlBytes: Buffer.byteLength(JSON.stringify(query.rows)),
          commercialInputBytes:
            Buffer.byteLength(JSON.stringify(fixture.publicRows)) +
            Buffer.byteLength(JSON.stringify(fixture.privateRows)),
          factsMs,
          sessionBuildMs: session.buildMs,
          sessionPrepareMs: session.prepareMs,
          sessionSourceBytes: session.sourceBytes,
          samples,
          exportMs,
          exportRows: selected.rows.length,
          catalogueRows: catalogue.rows.length,
          legacy,
          staleRejected: true,
          memory: {
            beforeSql,
            afterSql,
            afterFacts,
            afterSessionBuild,
            afterQueries,
            afterExport,
            scope: "process cumulative; no GC control; not incremental memory or database RSS",
          },
        });
      }
    });
  return evidence;
}

/** Real small-fixture all-page/export proof. No permission inferred from product visibility. */
export async function verifyActualProductReadSession(input: {
  db: Db;
  identity: Identity;
  graph: Row[];
  own: Row[];
  authors: Row[];
  legacyProducts: Row[];
  publicDirect: Row[];
  publicHttp: Row[];
  privateRows: Row[];
  sales: Row[];
  readThumbnails: (ids: string[]) => Promise<Row[]>;
  readExportGraph: (ids: string[]) => Promise<Row[]>;
  readExportHttp: (ids: string[]) => Promise<Row[]>;
}) {
  const { identity } = input;
  const seller = identity.sellerId;
  const compact = await readCompactProductSql(input.db, seller);
  const reference = graphCompactReference(input.graph, input.own, input.authors, seller);
  assert.deepEqual(compact.data, reference);
  const start = performance.now();
  const common = {
    privateRows: input.privateRows,
    sales: input.sales,
    ownGraph: input.own,
    currency: identity.currency,
    nativeDraftVariantIds: new Set<string>(),
    complete: true,
  };
  const facts = assembleCompactCommercial(compact.data, seller, {
    ...common,
    publicRows: input.publicDirect,
  });
  const legacy = verifyLegacyCommercialParity(
    compact.data,
    { ...common, publicRows: input.publicHttp },
    facts,
  );
  const oracleFacts = assembleCompactCommercial(reference, seller, {
    ...common,
    publicRows: input.publicHttp,
  });
  assert.deepEqual(facts, oracleFacts);
  const factsMs = performance.now() - start;
  const source = compactReadSource(compact.data, seller, facts.variants, facts.commercial);
  const session = createProductReadSession({
    identity,
    scope: compactSessionScope(compact.data, identity),
    source,
    exportFacts: input.privateRows,
  });
  const oracle = createProductReadSession({
    identity,
    scope: compactSessionScope(reference, identity),
    source: compactReadSource(reference, seller, oracleFacts.variants, oracleFacts.commercial),
    exportFacts: input.privateRows,
  });
  assert.equal(session.version, oracle.version);
  const samples: Row[] = [];
  for (const query of projectionQueries) {
    const begin = performance.now();
    const a = await session.page(identity, query, session.version);
    const ms = performance.now() - begin;
    const b = await oracle.page(identity, query, oracle.version);
    assert.deepEqual(a.page, b.page);
    samples.push({
      query,
      count: a.page.count,
      hash: hash(a.page),
      ms,
      pageBytes: Buffer.byteLength(JSON.stringify(a.page)),
    });
  }
  const first = await session.page(identity, {}, session.version);
  const thumbStart = performance.now();
  const hydrated = await hydrateProductPage(first.page.rows, input.readThumbnails);
  const thumbnailMs = performance.now() - thumbStart;
  const expectedThumb = new Map(input.legacyProducts.map((p) => [p.id, opt(p.thumbnail)]));
  for (const row of hydrated)
    assert.equal(row.product.thumbnail, expectedThumb.get(row.product.id));
  const exStart = performance.now();
  const all = await session.selectCatalogueExport(identity, session.version);
  const graphExport = await hydrateProductExport(all, input.readExportGraph);
  const exportGraphMs = performance.now() - exStart;
  const httpStart = performance.now();
  const httpExport = await hydrateProductExport(all, input.readExportHttp);
  const exportHttpMs = performance.now() - httpStart;
  const norm = (payload: typeof graphExport) => ({
    products: payload.products
      .map((p) => ({
        ...p,
        variants: (p.variants as Row[])
          .map((v) => ({
            ...v,
            options: (v.options as Row[]).sort((a, b) =>
              JSON.stringify(a).localeCompare(JSON.stringify(b)),
            ),
          }))
          .sort((a, b) => str((a as Row).id).localeCompare(str((b as Row).id))),
      }))
      .sort((a, b) => str((a as Row).id).localeCompare(str((b as Row).id))),
    offers: payload.offers,
  });
  assert.deepEqual(norm(graphExport), norm(httpExport));
  assert.equal(all.rows.length, compact.count);
  return {
    visible: compact.count,
    compactMs: compact.elapsedMs,
    compactBytes: compact.bytes,
    jitRestoration: compact.restoration,
    factsMs,
    sessionBuildMs: session.buildMs,
    sessionPrepareMs: session.prepareMs,
    sessionSourceBytes: session.sourceBytes,
    samples,
    thumbnailMs,
    thumbnailRows: hydrated.length,
    exportGraphMs,
    exportHttpMs,
    exportRows: all.rows.length,
    exportVariants: graphExport.products.reduce((sum, p) => sum + (p.variants as Row[]).length, 0),
    exportHash: hash(norm(graphExport)),
    legacy,
  };
}

/** Only called after AG354/356 independently verifies an actual owner native-draft item and stock. */
export async function verifyNativeDraftProductProjection(
  db: Db,
  seller: string,
  draftId: string,
  variantId: string,
  privateRow: Row,
  expectedUnits: number,
) {
  assertProductDirectEnv(process.env);
  const compact = await readCompactProductSql(db, seller);
  const exact = compact.data.filter((p) => p.id === draftId);
  assert(
    exact.length === 1 &&
      exact[0]?.status === "draft" &&
      exact[0].authored &&
      exact[0].variants.length === 1 &&
      exact[0].variants[0]?.id === variantId &&
      exact[0].variants[0]?.offerCount === 0,
  );
  assert(
    privateRow.product_id === draftId &&
      privateRow.variant_id === variantId &&
      privateRow.price === null &&
      privateRow.available === expectedUnits,
  );
  const commercialInput = {
    publicRows: [],
    privateRows: [privateRow],
    sales: [],
    ownGraph: [],
    nativeDraftVariantIds: new Set([variantId]),
    currency: "eur",
    complete: true,
  };
  const facts = assembleCompactCommercial(exact, seller, commercialInput);
  const projected = await projectCompactDiagnostic(
    exact,
    seller,
    { status: "draft" },
    facts.variants,
    facts.commercial,
    { products: "manage", offers: "manage", inventory: "manage" },
  );
  assert.equal(projected.rows.length, 1);
  const row = projected.rows[0]!;
  assert(
    "available" in row &&
      row.available === expectedUnits &&
      row.price === null &&
      row.sharePrice === null,
  );
  assert.equal(
    (
      await projectCompactDiagnostic(
        exact,
        seller,
        { stock: "unpriced" },
        facts.variants,
        facts.commercial,
        { products: "manage", offers: "manage", inventory: "manage" },
      )
    ).count,
    1,
  );
  return {
    verified: true,
    stock: expectedUnits,
    unpriced: true,
    publicOffer: false,
    hash: hash(projected),
  };
}
