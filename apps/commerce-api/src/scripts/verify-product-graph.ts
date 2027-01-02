import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  readProductGraphPages,
  VENDOR_PRODUCT_FIELDS,
  OWN_OFFER_FIELDS,
  PRODUCT_PUBLIC_OFFER_FIELDS,
  computedProductOffer,
  productContract,
  type ProductReadPort,
} from "../lib/seller-product-graph-probe";
import {
  assertDisposableProductSqlEnv,
  verifyProductSchema,
  syntheticProductSqlBench,
} from "../lib/seller-product-sql-bench";
import { verifyActualSqlProductIds } from "../lib/seller-product-sql-actual";
import {
  readDirectPublicOffers,
  compareDirectPublicOffers,
} from "../lib/seller-product-direct-probe";
import {
  verifyActualProductReadSession,
  verifyProductReadSessionScale,
} from "../lib/seller-product-read-session";
import {
  verifyCompactAgainstGraph,
  verifySyntheticCompact,
} from "../lib/seller-product-compact-probe";
import {
  verifyInventoryNativeDraft,
  verifyInventoryDraftItemCleanup,
} from "./verify-inventory-native-draft";

type Row = Record<string, any>;
const BASE = "http://127.0.0.1:19081";
const FIXTURES = [
  { handle: "agestyles-lab-a2", email: "seller@mercur.dev", sku: "AGESTYLES-LAB-A2-COMMON-01" },
  { handle: "agestyles-lab-b2", email: "kickz@mercur.dev", sku: "AGESTYLES-LAB-B2-COMMON-01" },
] as const;
const hash = (rows: unknown) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

export default async function verifyProductGraph({ container }: ExecArgs) {
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, BASE);
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
  const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  assert(password && password.length >= 12);
  assert(key?.startsWith("pk_"));
  const native = container.resolve(ContainerRegistrationKeys.QUERY);
  const sqlEnabled = process.env.AGESTYLES_PRODUCT_SQL_PROBE === "true";
  const dbConnection = sqlEnabled
    ? (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Parameters<
        typeof syntheticProductSqlBench
      >[0])
    : undefined;
  if (dbConnection) {
    assertDisposableProductSqlEnv(process.env);
    // Check actual migrated schema before any temporary fixture work.
    await verifyProductSchema(dbConnection);
  }
  // Mercur 2.4.1 exposes wildcard subpath './*' and its own visibility implementation.
  const { getSellerProductVisibility } = await import("@mercurjs/core/api/vendor/products/helpers");
  let requests = 0,
    bytes = 0;
  const traces: {
    entity: string;
    count: number | null;
    skip: number | null;
    rows: number;
    elapsedMs: number;
  }[] = [];
  const port: ProductReadPort = async (input) => {
    const start = performance.now();
    const result = (await native.graph(
      input as Parameters<typeof native.graph>[0],
    )) as unknown as Awaited<ReturnType<ProductReadPort>>;
    traces.push({
      entity: input.entity,
      count: result.metadata?.count ?? null,
      skip: result.metadata?.skip ?? null,
      rows: result.data.length,
      elapsedMs: Math.round((performance.now() - start) * 100) / 100,
    });
    return result;
  };
  async function request(
    path: string,
    headers: Record<string, string>,
    status = 200,
    body?: unknown,
  ) {
    const r = await fetch(BASE + path, {
      headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
      method: body ? "POST" : "GET",
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    const raw = await r.text();
    requests++;
    bytes += Buffer.byteLength(raw);
    assert.equal(r.status, status, "Disposable product contract HTTP status");
    return (raw ? JSON.parse(raw) : {}) as Row;
  }
  const shops = await Promise.all(
    FIXTURES.map(async (f) => {
      const { data } = await native.graph({
        entity: "seller",
        fields: ["id", "handle", "metadata"],
        filters: { handle: f.handle },
      });
      assert.equal(data.length, 1);
      const seller = data[0] as Row;
      assert.equal(seller.handle, f.handle);
      assert.equal(seller.metadata?.agestyles_lab_fixture, "multi-store-v1");
      assert(typeof seller.id === "string");
      const { token } = await request("/auth/member/emailpass", {}, 200, {
        email: f.email,
        password,
      });
      assert(typeof token === "string" && token.length > 20);
      const headers = { authorization: "Bearer " + token, "x-seller-id": seller.id as string };
      const { seller_member } = await request(
        "/vendor/members/me?fields=id,is_owner,permissions",
        headers,
      );
      assert(seller_member?.is_owner === true && seller_member.permissions?.products === "manage");
      return { sellerId: seller.id as string, headers, f };
    }),
  );
  assert.notEqual(shops[0]?.sellerId, shops[1]?.sellerId);
  const regionBody = await request("/store/regions?fields=id,currency_code", {
    "x-publishable-api-key": key!,
  });
  const region = (regionBody.regions as Row[]).find((r) => r.currency_code === "eur");
  assert(region && typeof region.id === "string");
  // The earlier commercial test publishes its drafts; create one explicit unsold fixture here.
  // Only the already verified A2 owner may create/delete this exact unique test record.
  const draftRequest = randomUUID();
  const draftTitle = "AG331 isolated draft " + draftRequest;
  const draftMark = shops[0]!.sellerId + ":" + draftRequest;
  const findDraft = async () => {
    const { data } = await native.graph({
      entity: "product",
      fields: ["id", "title", "status", "metadata"],
      filters: { title: draftTitle },
    });
    assert(data.length <= 1, "Unique draft fixture title expected");
    const row = data[0] as Row | undefined;
    if (row)
      assert(
        row.title === draftTitle &&
          row.metadata?.agestyles_request_id === draftMark &&
          row.status === "draft" &&
          typeof row.id === "string",
        "Refuse cleanup of any other record",
      );
    return row;
  };
  assert.equal(await findDraft(), undefined, "Unique disposable marker already exists");
  let draftId: string | undefined;
  let draftInventoryItemId: string | undefined;
  const evidence: Row[] = [];
  try {
    // Use the existing authorized route, no stock, price, publication or direct SQL.
    const { product, repeated } = await request(
      "/vendor/agestyles/products",
      shops[0]!.headers,
      201,
      {
        title: draftTitle,
        request_id: draftRequest,
        draft: true,
        variants: [{ title: "Única" }],
        ...(process.env.AGESTYLES_INVENTORY_COMMERCIAL_PROBE === "true"
          ? {
              attributes: [
                {
                  title: "Marca",
                  type: "multi_select",
                  is_variant_axis: false,
                  values: ["AG354Lab"],
                },
              ],
            }
          : {}),
      },
    );
    assert.equal(repeated, false);
    assert(product?.status === "draft" && typeof product.id === "string");
    draftId = product.id;
    assert.equal((await findDraft())?.id, draftId);
    await request("/vendor/products/" + draftId + "?fields=id,status", shops[0]!.headers, 200);
    await request("/vendor/products/" + draftId + "?fields=id,status", shops[1]!.headers, 404);

    const verifiedProducts: Map<string, Row>[] = [];
    const sharedVariants: string[] = [];
    for (let i = 0; i < shops.length; i++) {
      const { sellerId, headers, f } = shops[i]!;
      const visibility = await getSellerProductVisibility(container, sellerId);
      const graph = await readProductGraphPages(
        port,
        "product",
        VENDOR_PRODUCT_FIELDS,
        await visibility.graph(),
        3,
      );
      assert.equal(graph.complete, true, "Graph pagination contract incomplete");
      const prev: Row[] = [];
      let expected: number | undefined;
      for (let offset = 0; offset < 20000; offset += 3) {
        const args = new URLSearchParams({
          limit: "3",
          offset: String(offset),
          fields: VENDOR_PRODUCT_FIELDS.join(","),
        });
        const page = await request("/vendor/products?" + args, headers);
        assert(Number.isSafeInteger(page.count) && page.count >= 0);
        assert(
          expected === undefined || expected === page.count,
          "Vendor count changed during read",
        );
        expected = page.count;
        assert.equal(page.products.length, Math.min(3, expected! - offset));
        prev.push(...page.products);
        if (prev.length === expected) break;
      }
      assert.equal(prev.length, expected);
      const g = productContract(graph.data),
        h = productContract(prev);
      assert.equal(hash(g), hash(h), "Graph and actual vendor/products differ");
      const idMap = new Map(g.map((x) => [String(x.id), x]));
      assert.equal(idMap.size, g.length);
      verifiedProducts.push(idMap);
      // Offer facts are seller-scoped; do not traverse prices of shared master variants.
      const own = await readProductGraphPages(
        port,
        "offer",
        OWN_OFFER_FIELDS,
        { seller_id: sellerId },
        1,
      );
      assert.equal(own.complete, true, "Offer pagination contract incomplete");
      assert(own.data.length > 0 && own.data.every((o) => o.seller_id === sellerId));
      if (dbConnection) {
        const visibleIds = graph.data.map((p) => String(p.id));
        const creationRows: Row[] = [];
        for (let offset = 0; offset < visibleIds.length; offset += 200) {
          const page = await readProductGraphPages(
            port,
            "product_change_action",
            ["id", "product_id", "product_change.created_by", "action"],
            { product_id: visibleIds.slice(offset, offset + 200), action: "PRODUCT_ADD" },
          );
          assert(page.complete, "Author provenance Graph pages incomplete");
          creationRows.push(...page.data);
        }
        const sqlEvidence = await verifyActualSqlProductIds(
          dbConnection,
          sellerId,
          graph.data,
          own.data,
          creationRows,
          [
            {},
            { status: "draft" },
            { status: "archived" },
            { status: "published" },
            { q: f.sku },
            { q: FIXTURES[1 - i]!.sku },
            { q: "Talla M" },
            { q: "pullover" },
          ],
        );
        console.log(JSON.stringify({ fixture: f.handle, sqlDiagnostic: sqlEvidence }));
        if (process.env.AGESTYLES_PRODUCT_COMPACT_PROBE === "true") {
          const start = performance.now(),
            requestStart = requests,
            byteStart = bytes;
          const publicRows: Row[] = [];
          let publicCount: number | undefined;
          for (let offset = 0; offset < 1000; offset += 100) {
            const args = new URLSearchParams({
              seller_id: sellerId,
              region_id: region.id,
              fields: PRODUCT_PUBLIC_OFFER_FIELDS,
              limit: "100",
              offset: String(offset),
            });
            const page = await request("/store/offers?" + args, { "x-publishable-api-key": key! });
            assert(Number.isSafeInteger(page.count) && page.count >= 0 && page.count <= 1000);
            assert(publicCount === undefined || publicCount === page.count);
            publicCount = page.count;
            assert(page.offers.length === Math.min(100, publicCount! - offset));
            publicRows.push(...page.offers);
            if (publicRows.length === publicCount) break;
          }
          assert.equal(publicRows.length, publicCount);
          const discounts = await request("/vendor/agestyles/discounts", headers);
          assert(Array.isArray(discounts.offers) && Array.isArray(discounts.sales));
          const readMs = performance.now() - start;
          const diagnostic = await verifyCompactAgainstGraph(
            dbConnection,
            sellerId,
            graph.data,
            own.data,
            creationRows,
            {
              publicRows,
              privateRows: discounts.offers,
              sales: discounts.sales,
              ownGraph: own.data,
              nativeDraftVariantIds: new Set(),
              currency: region.currency_code,
              complete: true,
            },
          );
          console.log(
            "AGESTYLES_PRODUCT_COMPACT_REAL " +
              JSON.stringify({
                fixture: f.handle,
                selectedCurrency: region.currency_code,
                additionalHttp: requests - requestStart,
                additionalBytes: bytes - byteStart,
                commercialReadMs: readMs,
                diagnostic,
              }),
          );
          if (process.env.AGESTYLES_PRODUCT_DIRECT_PROBE === "true") {
            const reqStart = requests,
              bytesStart = bytes;
            const { seller_member: me } = await request(
              "/vendor/members/me?fields=id,is_owner,permissions",
              headers,
            );
            assert(me?.is_owner === true && typeof me.id === "string");
            const { data: members } = await native.graph({
              entity: "member",
              fields: ["id"],
              filters: { email: f.email },
            });
            assert(members.length === 1 && typeof members[0]?.id === "string");
            const memberId = members[0]!.id;
            const sellerModule = container.resolve("seller") as unknown as {
              listSellerMembers(filters: Record<string, unknown>): Promise<Row[]>;
            };
            const links = await sellerModule.listSellerMembers({
              id: me.id,
              seller_id: sellerId,
              member_id: memberId,
            });
            assert(
              links.length === 1 &&
                links[0]?.id === me.id &&
                links[0]?.seller_id === sellerId &&
                links[0]?.member_id === memberId,
            );
            const direct = await readDirectPublicOffers(
              container,
              key!,
              region.id,
              sellerId,
              visibleIds,
            );
            const agreement = compareDirectPublicOffers(direct.rows, publicRows);
            const identity = {
              sellerId,
              memberId,
              membershipId: me.id,
              regionId: direct.regionId,
              currency: direct.currency,
              channelId: direct.channelId,
              permissionsEnforced: true,
              products: me.permissions.products,
              offers: me.permissions.offers,
              inventory: me.permissions.inventory_items,
            };
            const exportFields = [
              "id",
              "title",
              "description",
              "variants.id",
              "variants.title",
              "variants.sku",
              "variants.options.value",
              "variants.options.option.title",
            ];
            const session = await verifyActualProductReadSession({
              db: dbConnection,
              identity,
              graph: graph.data,
              own: own.data,
              authors: creationRows,
              legacyProducts: prev,
              publicDirect: direct.rows,
              publicHttp: publicRows,
              privateRows: discounts.offers,
              sales: discounts.sales,
              readThumbnails: async (ids) =>
                (
                  await native.graph({
                    entity: "product",
                    fields: ["id", "thumbnail"],
                    filters: { id: ids },
                  })
                ).data as Row[],
              readExportGraph: async (ids) =>
                (
                  await native.graph({
                    entity: "product",
                    fields: exportFields,
                    filters: { id: ids },
                  })
                ).data as Row[],
              readExportHttp: async (ids) => {
                assert(ids.length <= 100);
                const args = new URLSearchParams({
                  limit: "100",
                  offset: "0",
                  fields: exportFields.join(","),
                });
                const page = await request("/vendor/products?" + args, headers);
                assert.equal(page.count, ids.length);
                const allowed = new Set(ids);
                assert(
                  page.products.length === ids.length &&
                    page.products.every((p: Row) => allowed.has(p.id)),
                );
                return page.products as Row[];
              },
            });
            console.log(
              "AGESTYLES_PRODUCT_DIRECT_REAL " +
                JSON.stringify({
                  fixture: f.handle,
                  currency: direct.currency,
                  sourceCount: direct.sourceCount,
                  directMs: direct.elapsedMs,
                  contextMs: direct.contextMs,
                  graphCalls: direct.graphCalls,
                  graphBytes: direct.graphBytes,
                  enrichCalls: direct.enrichCalls,
                  enrichMs: direct.enrichMs,
                  resultBytes: direct.resultBytes,
                  additionalHttp: requests - reqStart,
                  additionalBytes: bytes - bytesStart,
                  agreement,
                  session,
                }),
            );
          }
        }
      }
      const common = own.data.find((o) => o.sku === f.sku) as Row;
      assert(common && idMap.has(common.product_id), "Shared master fixture missing");
      sharedVariants.push(common.variant_id);
      const discount = await request("/vendor/agestyles/discounts", headers);
      const privateOffer = (discount.offers as Row[]).find(
        (o) => o.variant_id === common.variant_id && o.product_id === common.product_id,
      );
      assert.equal(privateOffer?.sku, f.sku);
      const qs = new URLSearchParams({
        seller_id: sellerId,
        region_id: region.id,
        id: common.id,
        fields: PRODUCT_PUBLIC_OFFER_FIELDS,
        limit: "1",
      });
      const publicPage = await request("/store/offers?" + qs, { "x-publishable-api-key": key! });
      const offer = publicPage.offers?.[0];
      assert(
        publicPage.offers?.length === 1 && offer.id === common.id && offer.seller_id === sellerId,
      );
      assert.equal(offer.variant_id, common.variant_id);
      assert.equal(offer.sku, f.sku);
      assert(
        computedProductOffer(offer, "eur"),
        "Explicit regional computed price/stock/price-set required",
      );
      assert.equal(
        Number(offer.calculated_price.calculated_amount),
        49,
        "Fixture EUR amount changed",
      );
      await request(
        "/vendor/products?limit=1&fields=id",
        { ...headers, "x-seller-id": shops[1 - i]!.sellerId },
        403,
      );
      evidence.push({
        fixture: f.handle,
        productCount: g.length,
        graphHash: hash(g),
        offerCount: own.data.length,
        sharedPublicStock: offer.in_stock,
        privateSkuMatches: true,
        publicSkuMatches: true,
        foreignDenial: true,
      });
    }
    assert.equal(
      sharedVariants[0],
      sharedVariants[1],
      "Same shared variant must have independent seller SKUs",
    );
    assert(
      draftId && verifiedProducts[0]!.get(draftId)?.status === "draft",
      "The marked A2 draft must be visible in its full list",
    );
    assert(!verifiedProducts[1]!.has(draftId), "A2 draft must not appear in B2 list");
    if (draftId)
      await verifyInventoryNativeDraft(
        container,
        request,
        shops[0]!,
        shops[1]!,
        draftId,
        draftTitle,
        draftMark,
        (id) => {
          draftInventoryItemId = id;
        },
      );
    console.log(
      JSON.stringify({ evidence, ownDraft: 1, graphTraces: traces, requests, bytes }, null, 2),
    );
  } finally {
    // Also recover the exact record if an HTTP reply was lost after successful creation.
    const row = await findDraft();
    if (row) {
      if (draftId !== undefined) assert.equal(row.id, draftId);
      const id = String(row.id);
      const cleanup = await request(
        "/vendor/agestyles/products/" + id + "/changes",
        shops[0]!.headers,
        200,
        { action: "delete" },
      );
      assert.equal(cleanup.deleted, true, "Existing cleanup route must delete unsold fixture");
      assert.equal(await findDraft(), undefined, "Disposable draft remained after cleanup");
      await request("/vendor/products/" + id + "?fields=id", shops[0]!.headers, 404);
    } else if (draftId !== undefined) {
      await request("/vendor/products/" + draftId + "?fields=id", shops[0]!.headers, 404);
    }
    if (draftInventoryItemId)
      await verifyInventoryDraftItemCleanup(container, shops[0]!, draftInventoryItemId);
    console.log("AG331 draft cleanup verified");
  }
  console.log(
    "PASS: pinned Mercur visibility and Graph paging match two authorized vendor HTTP lists",
  );
  if (dbConnection && process.env.AGESTYLES_PRODUCT_DIRECT_PROBE === "true") {
    for (const row of await verifyProductReadSessionScale(dbConnection))
      console.log("AGESTYLES_PRODUCT_READ_SESSION_SCALE " + JSON.stringify(row));
  } else if (dbConnection && process.env.AGESTYLES_PRODUCT_COMPACT_PROBE === "true") {
    for (const row of await verifySyntheticCompact(dbConnection))
      console.log("AGESTYLES_PRODUCT_COMPACT_SCALE " + JSON.stringify(row));
  } else if (dbConnection) {
    const sqlBench = await syntheticProductSqlBench(dbConnection);
    if (process.env.AGESTYLES_PRODUCT_JIT_PROBE === "true") {
      for (const record of sqlBench) {
        const { plans, ...summary } = record;
        console.log("AGESTYLES_PRODUCT_JIT_EVIDENCE " + JSON.stringify(summary));
        if (plans) {
          const encoded = gzipSync(JSON.stringify(plans)).toString("base64");
          console.log(
            "AGESTYLES_PRODUCT_JIT_PLANS " +
              JSON.stringify({ n: record.n, raw: record.raw, encoding: "gzip+base64", encoded }),
          );
        }
      }
    } else {
      console.log("AGESTYLES_PRODUCT_SQL_EVIDENCE " + JSON.stringify(sqlBench));
    }
    console.log("PASS: SQL scope/text diagnostic and temporary benchmark");
  }
}
