import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { teams } from "../lib/store-membership";
import { storeOffers } from "../lib/product-sale";
import { readDiscounts } from "../lib/offer-discounts";
import {
  readCompactProductSql,
  assembleCompactCommercial,
  projectCompactDiagnostic,
  type Compact,
} from "../lib/seller-product-compact-probe";
import {
  readDirectPublicOffers,
  compareDirectPublicOffers,
} from "../lib/seller-product-direct-probe";
import {
  PRODUCT_PUBLIC_OFFER_FIELDS,
  type ProductReadPort,
} from "../lib/seller-product-graph-probe";
import { selectProductCommercialCandidates } from "../lib/seller-product-commercial-candidates";
import { readCandidatePrivateFacts } from "../lib/seller-product-candidate-private-probe";
import { readCandidateSaleBadges } from "../lib/seller-product-candidate-sale-probe";
type Row = Record<string, unknown>;
type Scope = ExecArgs["container"];
const BASE = "http://127.0.0.1:19081";
const fullRights = { products: "manage", offers: "manage", inventory: "manage" } as const;
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
function guard() {
  assert.equal(process.env.AGESTYLES_PRODUCT_CANDIDATE_PROBE, "true");
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(process.env.AGESTYLES_PRODUCT_COMPACT_PROBE, "true");
  assert.equal(process.env.AGESTYLES_PRODUCT_DIRECT_PROBE, "true");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, BASE);
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert(
    db.protocol === "postgres:" &&
      db.hostname === "127.0.0.1" &&
      db.port === "15472" &&
      db.pathname === "/agestyles_mercur_lab",
  );
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  assert(key && key.startsWith("pk_"));
  return key;
}
function ports(container: Scope) {
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Parameters<
    typeof readCompactProductSql
  >[0] &
    Parameters<typeof readCandidateSaleBadges>[0]["db"];
  const port: ProductReadPort = async (input) =>
    (await native.graph(input as Parameters<typeof native.graph>[0])) as unknown as Awaited<
      ReturnType<ProductReadPort>
    >;
  const links: Parameters<typeof readCandidatePrivateFacts>[0]["links"] = async (input) =>
    (await native.graph(input as Parameters<typeof native.graph>[0])).data as Row[];
  return { native, db, port, links };
}
function normalize(rows: Row[]) {
  return rows
    .map((r) => ({
      product_id: r.product_id,
      variant_id: r.variant_id,
      sku: r.sku ?? null,
      price: r.price ?? null,
      currency_code: r.currency_code,
      available: r.available ?? null,
    }))
    .sort((a, b) => String(a.variant_id).localeCompare(String(b.variant_id)));
}
function normalizeSales(rows: Row[]) {
  const byProduct = new Map<unknown, Row>();
  for (const r of rows)
    byProduct.set(r.product_id, {
      product_id: r.product_id,
      starts_at: r.starts_at ?? null,
      ends_at: r.ends_at,
    });
  return [...byProduct.values()].sort((a, b) =>
    String(a.product_id).localeCompare(String(b.product_id)),
  );
}
function provenNative(data: readonly Compact[], privateRows: Row[]) {
  const rows = new Map(privateRows.map((r) => [r.variant_id, r]));
  return new Set(
    data.flatMap((p) =>
      p.status === "draft" && p.authored
        ? p.variants.flatMap((v) => {
            const r = rows.get(v.id);
            return v.offerCount === 0 &&
              r?.product_id === p.id &&
              r.price === null &&
              r.available != null
              ? [v.id]
              : [];
          })
        : [],
    ),
  );
}
async function legacy(
  container: Scope,
  seller: string,
): Promise<{ privateRows: Row[]; sales: Row[] }> {
  const [privateRows, discounts] = await Promise.all([
    storeOffers(container, seller),
    readDiscounts(container, { seller_id: seller }),
  ]);
  return {
    privateRows,
    sales: discounts.flatMap(({ product_id, price, sale }) =>
      sale && sale.amount < price
        ? [{ product_id, starts_at: sale.starts_at, ends_at: sale.ends_at }]
        : [],
    ),
  };
}
async function scoped(
  container: Scope,
  seller: string,
  regionId: string,
  key: string,
  data: readonly Compact[],
) {
  const { db, port, links } = ports(container);
  const started = performance.now();
  const [privateRead, publicRead] = await Promise.all([
    readCandidatePrivateFacts({
      sellerId: seller,
      data,
      rights: { price: true, stock: true },
      port,
      links,
    }),
    readDirectPublicOffers(
      container,
      key,
      regionId,
      seller,
      data.map((p) => p.id),
    ),
  ]);
  const saleRead = await readCandidateSaleBadges({
    sellerId: seller,
    ownGraph: privateRead.ownGraph,
    privateRows: privateRead.rows,
    db,
    port,
  });
  return { privateRead, publicRead, saleRead, elapsedMs: performance.now() - started };
}
async function fixtureOwner(container: Scope, sellerId: string, email: string) {
  const { data: members } = await ports(container).native.graph({
    entity: "member",
    fields: ["id"],
    filters: { email },
  });
  assert(members.length === 1 && typeof members[0]?.id === "string");
  const links = await teams(container).listSellerMembers({
    seller_id: sellerId,
    member_id: members[0].id,
  });
  assert(
    links.length === 1 &&
      links[0]?.seller_id === sellerId &&
      links[0]?.member_id === members[0].id &&
      links[0]?.is_owner === true,
  );
}
export async function verifyCandidatePriceContext(
  container: Scope,
  input: {
    sellerId: string;
    variantId: string;
    regionId: string;
    expectedBase: number;
    expectedPublic: number;
    activeSale: boolean;
  },
) {
  if (process.env.AGESTYLES_PRODUCT_CANDIDATE_PROBE !== "true") return;
  const key = guard();
  await fixtureOwner(container, input.sellerId, "seller@mercur.dev");
  const compact = await readCompactProductSql(ports(container).db, input.sellerId);
  const data = compact.data.filter((p) => p.variants.some((v) => v.id === input.variantId));
  assert.equal(data.length, 1);
  const selected = await scoped(container, input.sellerId, input.regionId, key, data);
  const old = await legacy(container, input.sellerId);
  const ids = new Set(data.map((p) => p.id));
  assert.deepEqual(
    normalize(selected.privateRead.rows),
    normalize(old.privateRows.filter((r) => ids.has(String(r.product_id)))),
  );
  assert.deepEqual(
    normalizeSales(selected.saleRead.sales),
    normalizeSales(old.sales.filter((r) => ids.has(String(r.product_id)))),
  );
  const row = selected.privateRead.rows.find((r) => r.variant_id === input.variantId);
  assert(row?.price === input.expectedBase && row.currency_code === "usd");
  const pub = selected.publicRead.rows.find((r) => r.variant_id === input.variantId);
  const calculated = (pub?.calculated_price as Row | undefined)?.calculated_amount;
  assert(calculated != null, "Computed public price missing");
  assert.equal(Number(calculated), input.expectedPublic);
  assert.equal((pub?.calculated_price as Row)?.currency_code, "usd");
  assert.equal(
    selected.saleRead.sales.some((r) => ids.has(String(r.product_id))),
    input.activeSale,
  );
  console.log(
    "AGESTYLES_PRODUCT_CANDIDATE_USD " +
      JSON.stringify({
        base: row.price,
        public: input.expectedPublic,
        activeSale: input.activeSale,
        private: selected.privateRead.diagnostic,
        sale: selected.saleRead.diagnostic,
        publicMs: selected.publicRead.elapsedMs,
      }),
  );
}
export async function verifyCandidateNativeProduct(
  container: Scope,
  input: { sellerId: string; draftId: string; variantId: string; expectedUnits: number },
) {
  if (process.env.AGESTYLES_PRODUCT_CANDIDATE_PROBE !== "true") return;
  guard();
  await fixtureOwner(container, input.sellerId, "seller@mercur.dev");
  const { db, port, links } = ports(container);
  const compact = await readCompactProductSql(db, input.sellerId);
  const data = compact.data.filter((p) => p.id === input.draftId);
  assert(data.length === 1 && data[0]?.authored && data[0]?.status === "draft");
  const read = await readCandidatePrivateFacts({
    sellerId: input.sellerId,
    data,
    rights: { price: true, stock: true },
    port,
    links,
  });
  const { privateRows } = await legacy(container, input.sellerId);
  assert.deepEqual(
    normalize(read.rows),
    normalize(privateRows.filter((r) => r.product_id === input.draftId)),
  );
  assert(read.ownGraph.length === 0 && read.nativeDraftVariantIds.has(input.variantId));
  const row = read.rows.find((r) => r.variant_id === input.variantId);
  assert(row?.available === input.expectedUnits && row.price === null);
  const stockOnly = await readCandidatePrivateFacts({
    sellerId: input.sellerId,
    data,
    rights: { price: false, stock: true },
    port,
    links,
  });
  assert.deepEqual(normalize(stockOnly.rows), normalize(read.rows));
  const priceOnly = await readCandidatePrivateFacts({
    sellerId: input.sellerId,
    data,
    rights: { price: true, stock: false },
    port,
    links,
  });
  assert.equal(priceOnly.rows.length, 0);
  console.log(
    "AGESTYLES_PRODUCT_CANDIDATE_NATIVE " +
      JSON.stringify({
        units: row.available,
        unpriced: true,
        stockMaskExact: true,
        priceNoPrivateStock: true,
        diagnostic: read.diagnostic,
      }),
  );
}
export default async function verifyProductCandidateScope({ container }: ExecArgs) {
  const key = guard();
  const { native, db, port, links } = ports(container);
  const { data: regions } = await native.graph({
    entity: "region",
    fields: ["id", "currency_code"],
  });
  const eur = regions.find((r) => r.currency_code === "eur");
  assert(eur && typeof eur.id === "string");
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  assert(password && password.length >= 12);
  const http = async (
    path: string,
    headers: Record<string, string>,
    body?: Row,
  ): Promise<{ data: Record<string, any>; bytes: number; ms: number }> => {
    const start = performance.now();
    const r = await fetch(BASE + path, {
      method: body ? "POST" : "GET",
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    assert(r.ok, "Scoped candidate HTTP oracle status " + r.status);
    const raw = await r.text();
    return {
      data: JSON.parse(raw) as Record<string, any>,
      bytes: Buffer.byteLength(raw),
      ms: performance.now() - start,
    };
  };
  const report: Row[] = [];
  for (const fixture of [
    {
      handle: "agestyles-lab-a2",
      email: "seller@mercur.dev",
      sku: "AGESTYLES-LAB-A2-COMMON-01",
      foreign: "AGESTYLES-LAB-B2-COMMON-01",
    },
    {
      handle: "agestyles-lab-b2",
      email: "kickz@mercur.dev",
      sku: "AGESTYLES-LAB-B2-COMMON-01",
      foreign: "AGESTYLES-LAB-A2-COMMON-01",
    },
  ]) {
    const { data: sellers } = await native.graph({
      entity: "seller",
      fields: ["id", "handle", "metadata"],
      filters: { handle: fixture.handle },
    });
    assert(
      sellers.length === 1 &&
        sellers[0]?.handle === fixture.handle &&
        sellers[0]?.metadata?.agestyles_lab_fixture === "multi-store-v1" &&
        typeof sellers[0]?.id === "string",
    );
    const seller: string = sellers[0]!.id;
    await fixtureOwner(container, seller, fixture.email);
    const compact = await readCompactProductSql(db, seller);
    const started = performance.now();
    const oldPending: Promise<{ privateRows: Row[]; sales: Row[] }> = legacy(container, seller);
    const publicPending = readDirectPublicOffers(
      container,
      key,
      eur.id,
      seller,
      compact.data.map((p) => p.id),
    );
    const legacySource: { privateRows: Row[]; sales: Row[] } = await oldPending;
    const fullPublic = await publicPending;
    const legacyMs = performance.now() - started;
    const token: unknown = (
      await http("/auth/member/emailpass", {}, { email: fixture.email, password })
    ).data.token;
    assert(typeof token === "string" && token.length > 20);
    const headers: Record<string, string> = {
      authorization: "Bearer " + token,
      "x-seller-id": seller,
    };
    const me = (await http("/vendor/members/me?fields=id,is_owner,permissions", headers)).data
      .seller_member;
    assert(
      me?.is_owner === true &&
        me.permissions?.products === "manage" &&
        me.permissions?.offers === "manage" &&
        me.permissions?.inventory_items === "manage",
    );
    const [legacyHttp, publicHttp]: [
      Awaited<ReturnType<typeof http>>,
      Awaited<ReturnType<typeof http>>,
    ] = await Promise.all([
      http("/vendor/agestyles/discounts", headers),
      http(
        "/store/offers?" +
          new URLSearchParams({
            seller_id: seller,
            region_id: eur.id,
            fields: PRODUCT_PUBLIC_OFFER_FIELDS,
            limit: "100",
            offset: "0",
          }),
        { "x-publishable-api-key": key },
      ),
    ]);
    assert.deepEqual(
      normalize(legacyHttp.data.offers as Row[]),
      normalize(legacySource.privateRows),
    );
    assert.deepEqual(
      normalizeSales(legacyHttp.data.sales as Row[]),
      normalizeSales(legacySource.sales),
    );
    assert(publicHttp.data.count <= 100 && publicHttp.data.offers.length === publicHttp.data.count);
    compareDirectPublicOffers(fullPublic.rows, publicHttp.data.offers as Row[]);

    // Same scoped Graph owner identities as legacy, independent private source and full public helper.
    const full = await scoped(container, seller, eur.id, key, compact.data);
    assert.deepEqual(
      normalize(full.privateRead.rows),
      normalize(
        legacySource.privateRows.filter((r) => compact.data.some((p) => p.id === r.product_id)),
      ),
    );
    assert.deepEqual(normalizeSales(full.saleRead.sales), normalizeSales(legacySource.sales));
    compareDirectPublicOffers(full.publicRead.rows, fullPublic.rows);
    const fullFacts = assembleCompactCommercial(compact.data, seller, {
      ownGraph: full.privateRead.ownGraph,
      privateRows: legacySource.privateRows,
      publicRows: fullPublic.rows,
      sales: legacySource.sales,
      currency: "eur",
      nativeDraftVariantIds: provenNative(compact.data, legacySource.privateRows),
      complete: true,
    });
    const category = compact.data.flatMap((p) => p.categories)[0]?.id;
    const queries: Record<string, unknown>[] = [
      {},
      { q: fixture.sku },
      { q: fixture.foreign },
      { q: fixture.sku, sort: "stock", stock: "low" },
      { q: "Talla M pullover", sort: "price" },
      ...(category ? [{ category, sort: "name" }] : []),
    ];
    const samples: Row[] = [];
    for (const query of queries) {
      const t0 = performance.now(),
        candidate = await selectProductCommercialCandidates(compact.data, query),
        candidateMs = performance.now() - t0;
      const ids = new Set(candidate.ids);
      const read = await scoped(container, seller, eur.id, key, candidate.data);
      assert.deepEqual(
        normalize(read.privateRead.rows),
        normalize(legacySource.privateRows.filter((r) => ids.has(String(r.product_id)))),
      );
      assert.deepEqual(
        normalizeSales(read.saleRead.sales),
        normalizeSales(legacySource.sales.filter((r) => ids.has(String(r.product_id)))),
      );
      compareDirectPublicOffers(
        read.publicRead.rows,
        fullPublic.rows.filter((r) => ids.has(String(r.product_id))),
      );
      const facts = assembleCompactCommercial(candidate.data, seller, {
        ownGraph: read.privateRead.ownGraph,
        privateRows: read.privateRead.rows,
        publicRows: read.publicRead.rows,
        sales: read.saleRead.sales,
        currency: "eur",
        nativeDraftVariantIds: read.privateRead.nativeDraftVariantIds,
        complete: true,
      });
      const actual = await projectCompactDiagnostic(
        compact.data,
        seller,
        query,
        facts.variants,
        facts.commercial,
        fullRights,
      );
      const expected = await projectCompactDiagnostic(
        compact.data,
        seller,
        query,
        fullFacts.variants,
        fullFacts.commercial,
        fullRights,
      );
      assert.deepEqual(actual, expected, "Actual candidate page differs");
      const totalMs = performance.now() - t0; // includes independent oracle projection; not endpoint latency
      samples.push({
        queryKeys: Object.keys(query),
        queryType:
          query.q === fixture.sku
            ? "own-sku"
            : query.q === fixture.foreign
              ? "foreign-sku"
              : query.q
                ? "text"
                : query.category
                  ? "category"
                  : "broad",
        candidateProducts: candidate.ids.length,
        count: actual.count,
        candidateMs,
        scopedCommercialMs: read.elapsedMs,
        totalWithOracleMs: totalMs,
        private: read.privateRead.diagnostic,
        sale: read.saleRead.diagnostic,
        publicGraphCalls: read.publicRead.graphCalls,
        publicGraphBytes: read.publicRead.graphBytes,
        publicResultBytes: read.publicRead.resultBytes,
        pageBytes: bytes(actual),
        hash: hash(actual),
      });
    }
    const exact = await selectProductCommercialCandidates(compact.data, { q: fixture.sku });
    assert(exact.data.length >= 1);
    const priceOnly = await readCandidatePrivateFacts({
      sellerId: seller,
      data: exact.data,
      rights: { price: true, stock: false },
      port,
      links,
    });
    const stockOnly = await readCandidatePrivateFacts({
      sellerId: seller,
      data: exact.data,
      rights: { price: false, stock: true },
      port,
      links,
    });
    const ids = new Set(exact.ids);
    assert.deepEqual(
      normalize(priceOnly.rows),
      normalize(
        legacySource.privateRows
          .filter(
            (r) =>
              ids.has(String(r.product_id)) &&
              full.privateRead.ownGraph.some((o) => o.variant_id === r.variant_id),
          )
          .map((r) => ({ ...r, available: null })),
      ),
    );
    assert.deepEqual(
      normalize(stockOnly.rows),
      normalize(
        legacySource.privateRows
          .filter((r) => ids.has(String(r.product_id)))
          .map((r) => ({ ...r, price: null })),
      ),
    );
    report.push({
      fixture: fixture.handle,
      visible: compact.count,
      structureMs: compact.elapsedMs,
      structureBytes: compact.bytes,
      legacyCommercialMs: legacyMs,
      legacyHttpPrivateMs: legacyHttp.ms,
      legacyHttpPrivateBytes: legacyHttp.bytes,
      legacyHttpPublicMs: publicHttp.ms,
      legacyHttpPublicBytes: publicHttp.bytes,
      legacyPrivateBytes: bytes(legacySource.privateRows),
      legacyPublicBytes: fullPublic.resultBytes,
      fullScopedMs: full.elapsedMs,
      fullScopedPrivate: full.privateRead.diagnostic,
      fullScopedSale: full.saleRead.diagnostic,
      samples,
      priceMask: priceOnly.diagnostic,
      stockMask: stockOnly.diagnostic,
      roleMaskScope: "authorized owner with narrower field selection; not a mixed-role session",
    });
  }
  console.log("AGESTYLES_PRODUCT_CANDIDATE_ACTUAL " + JSON.stringify(report));
}
