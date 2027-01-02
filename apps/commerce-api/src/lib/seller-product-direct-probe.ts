/** AG-357 diagnostic only. Reuses pinned Commerce public visibility/calculation functions.
 * Never import this into a runtime route until parity and authorization are verified.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { readProductGraphPages, type ProductReadPort } from "./seller-product-graph-probe";
type Row = Record<string, unknown>;
type Scope = ExecArgs["container"];
const positiveId = (v: unknown) => {
  assert(typeof v === "string" && v.length > 0);
  return v;
};
const optionalId = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
const num = (v: unknown) => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  assert(Number.isFinite(n));
  return n;
};
const record = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : undefined;
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function assertProductDirectEnv(env: Record<string, string | undefined>) {
  assert.equal(env.AGESTYLES_PRODUCT_DIRECT_PROBE, "true");
  assert.equal(env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(env.EXPO_PUBLIC_MEDUSA_URL, "http://127.0.0.1:19081");
  const db = new URL(env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
}
export function verifiedPublicContext(
  keys: Row[],
  regions: Row[],
  regionId: string,
  now = Date.now(),
) {
  assert.equal(keys.length, 1, "Exactly one verified publishable key required");
  const key = keys[0]!;
  positiveId(key.id);
  if (key.revoked_at) {
    const revoked = new Date(String(key.revoked_at)).getTime();
    assert(Number.isFinite(revoked) && revoked > now, "Publishable key revoked");
  }
  const links = key.sales_channels_link;
  assert(Array.isArray(links) && links.length === 1, "Exactly one linked sales channel required");
  const channelId = positiveId(record(links[0])?.sales_channel_id);
  assert.equal(regions.length, 1);
  assert.equal(regions[0]?.id, regionId);
  const currency = positiveId(regions[0]?.currency_code);
  assert(/^[a-z]{3}$/.test(currency));
  return { channelId, regionId, currency };
}
const publicFields = [
  "id",
  "seller_id",
  "product_id",
  "variant_id",
  "sku",
  "seller.id",
  "seller.status",
  "seller.closed_from",
  "seller.closed_to",
  "product.id",
  "product.status",
  "product_variant.price_set.id",
  "inventory_item_link.required_quantity",
  "inventory_item_link.inventory_item.location_levels.location_id",
  "inventory_item_link.inventory_item.location_levels.stocked_quantity",
  "inventory_item_link.inventory_item.location_levels.reserved_quantity",
];
export function directOfferContract(o: Row) {
  const price = record(o.calculated_price);
  const currency = price ? optionalId(price.currency_code) : null;
  const calculated = num(price?.calculated_amount),
    original = num(price?.original_amount);
  const quantity = num(o.inventory_quantity);
  assert(quantity !== null && quantity >= 0 && Number.isSafeInteger(quantity));
  assert(typeof o.in_stock === "boolean");
  if (price && calculated !== null)
    assert(currency && /^[a-z]{3}$/.test(currency) && calculated >= 0);
  return {
    id: positiveId(o.id),
    seller_id: positiveId(o.seller_id),
    product_id: positiveId(o.product_id),
    variant_id: positiveId(o.variant_id),
    sku: optionalId(o.sku),
    priceSetId: optionalId(record(record(o.product_variant)?.price_set)?.id),
    calculated_price: price
      ? {
          calculated_amount: calculated,
          original_amount: original,
          currency_code: currency,
          calculatedPriceId: optionalId(record(price.calculated_price)?.id),
          originalPriceId: optionalId(record(price.original_price)?.id),
        }
      : null,
    inventory_quantity: quantity,
    in_stock: o.in_stock,
  };
}
export function compareDirectPublicOffers(direct: Row[], http: Row[]) {
  const normalize = (arr: Row[]) => {
    const list = arr
      .map(directOfferContract)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, "Duplicate public offer");
    return list;
  };
  const actual = normalize(direct),
    expected = normalize(http);
  assert.deepEqual(
    actual,
    expected,
    "Direct Commerce helper differs from actual HTTP offer contract",
  );
  return {
    count: actual.length,
    hash: hash(actual),
    contractBytes: Buffer.byteLength(JSON.stringify(actual)),
  };
}
type EnrichPort = (rows: Row[]) => Promise<void>;
/** Exact scoped batches; incomplete graph result or duplicate source fails closed. */
export async function readScopedPublicBatches(input: {
  sellerId: string;
  productIds: string[];
  port: ProductReadPort;
  visible: (row: Row) => boolean;
  enrich: EnrichPort;
  maxOffers?: number;
}) {
  const { sellerId, port, visible, enrich } = input;
  const products = [...new Set(input.productIds.map(positiveId))].sort();
  assert(products.length === input.productIds.length && products.length <= 10000);
  const max = input.maxOffers ?? 60000;
  assert(Number.isSafeInteger(max) && max >= 1 && max <= 60000);
  const rows: Row[] = [],
    identities = new Set<string>(),
    variants = new Set<string>();
  let graphCalls = 0,
    graphBytes = 0,
    graphMs = 0,
    enrichMs = 0,
    enrichCalls = 0,
    sourceCount = 0;
  const traced: ProductReadPort = async (q) => {
    const start = performance.now();
    const result = await port(q);
    graphMs += performance.now() - start;
    graphCalls++;
    graphBytes += Buffer.byteLength(JSON.stringify(result.data));
    return result;
  };
  for (let i = 0; i < products.length; i += 100) {
    const ids = products.slice(i, i + 100),
      set = new Set(ids);
    const page = await readProductGraphPages(
      traced,
      "offer",
      publicFields,
      { seller_id: sellerId, product_id: ids },
      100,
      2000,
    );
    assert(page.complete, "Incomplete exact Graph offer batch");
    sourceCount += page.data.length;
    assert(sourceCount <= max, "Direct offer source cap exceeded");
    const eligible: Row[] = [];
    for (const row of page.data) {
      assert(
        row.seller_id === sellerId && set.has(positiveId(row.product_id)),
        "Foreign offer from source",
      );
      const id = positiveId(row.id),
        variant = positiveId(row.variant_id);
      assert(!identities.has(id) && !variants.has(variant), "Duplicate exact seller offer/variant");
      identities.add(id);
      variants.add(variant);
      // Independent upstream visibility helper, not an approximation of closed seller/status.
      if (visible(row)) eligible.push(row);
    }
    for (let j = 0; j < eligible.length; j += 100) {
      const batch = eligible.slice(j, j + 100);
      const start = performance.now();
      await enrich(batch);
      enrichMs += performance.now() - start;
      enrichCalls++;
      for (const o of batch) {
        const c = directOfferContract(o);
        // Retain only exact consumer facts, not nested inventories or price rules.
        rows.push({
          id: c.id,
          seller_id: c.seller_id,
          product_id: c.product_id,
          variant_id: c.variant_id,
          sku: c.sku,
          product_variant: { price_set: { id: c.priceSetId } },
          calculated_price: o.calculated_price ?? null,
          inventory_quantity: c.inventory_quantity,
          in_stock: c.in_stock,
        });
      }
    }
  }
  return {
    rows,
    sourceCount,
    graphCalls,
    graphBytes,
    graphMs,
    enrichCalls,
    enrichMs,
    resultBytes: Buffer.byteLength(JSON.stringify(rows)),
  };
}
export async function readDirectPublicOffers(
  scope: Scope,
  key: string,
  regionId: string,
  sellerId: string,
  productIds: string[],
) {
  assertProductDirectEnv(process.env);
  assert(key.startsWith("pk_"));
  const started = performance.now();
  const { ContainerRegistrationKeys } = await import("@medusajs/framework/utils");
  const native = scope.resolve(ContainerRegistrationKeys.QUERY);
  // Match pinned Medusa framework publishable-key middleware semantics; no token is returned/logged.
  const [{ data: keys }, { data: regions }] = await Promise.all([
    native.graph({
      entity: "api_key",
      fields: ["id", "revoked_at", "sales_channels_link.sales_channel_id"],
      filters: { token: key, type: "publishable" },
    }),
    native.graph({ entity: "region", fields: ["id", "currency_code"], filters: { id: regionId } }),
  ]);
  const context = verifiedPublicContext(keys as Row[], regions as Row[], regionId);
  const contextMs = performance.now() - started;
  const { isOfferVisibleInStore } = await import("@mercurjs/core/api/utils/list-offers");
  const { wrapOffersWithCalculatedPrices, wrapOffersWithInventoryQuantityForSalesChannel } =
    await import("@mercurjs/core/api/store/offers/helpers");
  const req = {
    scope,
    validatedQuery: { sales_channel_id: context.channelId },
    publishable_key_context: { sales_channel_ids: [context.channelId] },
    pricingContext: { region_id: context.regionId, currency_code: context.currency },
    // Anonymous public price context is intentional: member identity is not a buyer/customer group.
  };
  const port: ProductReadPort = async (input) =>
    (await native.graph(input as Parameters<typeof native.graph>[0])) as unknown as Awaited<
      ReturnType<ProductReadPort>
    >;
  const result = await readScopedPublicBatches({
    sellerId,
    productIds,
    port,
    visible: (row) => isOfferVisibleInStore(row as Parameters<typeof isOfferVisibleInStore>[0]),
    enrich: async (rows) => {
      await wrapOffersWithCalculatedPrices(
        req as unknown as Parameters<typeof wrapOffersWithCalculatedPrices>[0],
        rows as unknown as Parameters<typeof wrapOffersWithCalculatedPrices>[1],
      );
      await wrapOffersWithInventoryQuantityForSalesChannel(
        req as unknown as Parameters<typeof wrapOffersWithInventoryQuantityForSalesChannel>[0],
        rows as unknown as Parameters<typeof wrapOffersWithInventoryQuantityForSalesChannel>[1],
      );
    },
  });
  // Entire cost including context validation and dynamic imports.
  return {
    ...result,
    currency: context.currency,
    regionId: context.regionId,
    channelId: context.channelId,
    contextMs,
    elapsedMs: performance.now() - started,
  };
}
