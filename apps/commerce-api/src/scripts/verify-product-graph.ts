import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  const evidence: Row[] = [];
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
      assert(expected === undefined || expected === page.count, "Vendor count changed during read");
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
  const createdOnly = verifiedProducts[0]!.values();
  const ownDraft = [...createdOnly]
    .filter((p) => p.status === "draft" || p.status === "proposed")
    .filter((p) => !verifiedProducts[1]!.has(String(p.id))).length;
  assert(ownDraft > 0, "Need own draft/proposed fixture from earlier commercial checks");
  console.log(
    JSON.stringify({ evidence, ownDraft, graphTraces: traces, requests, bytes }, null, 2),
  );
  console.log(
    "PASS: pinned Mercur visibility and Graph paging match two authorized vendor HTTP lists",
  );
}
