/** Lab-only Products HTTP reader. No initialization or DB reads unless exact disposable guard. */
import assert from "node:assert/strict";
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { teams } from "./store-membership";
import { readDiscounts } from "./offer-discounts";
import { storeOffers } from "./product-sale";
import {
  assembleCompactCommercial,
  compactReadSource,
  readCompactProductSql,
} from "./seller-product-compact-probe";
import { readDirectPublicOffers, verifiedPublicContext } from "./seller-product-direct-probe";
import { readProductGraphPages, type ProductReadPort } from "./seller-product-graph-probe";
import {
  compactSessionScope,
  createProductReadSession,
  type ProductReadIdentity,
} from "./seller-product-read-session";

type Row = Record<string, unknown>;
type Right = ProductReadIdentity["products"];
export type LabProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: {
    products?: string;
    offers?: string;
    inventory_items?: string;
  };
  permissions_enforced?: boolean;
};

export class LabProductError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function productLabEnabled(env: Record<string, string | undefined>) {
  if (
    env.AGESTYLES_PRODUCT_LAB_HTTP !== "true" ||
    env.AGESTYLES_CI_DISPOSABLE !== "true" ||
    env.AGESTYLES_PRODUCT_DIRECT_PROBE !== "true" ||
    env.AGESTYLES_PRODUCT_COMPACT_PROBE !== "true" ||
    env.EXPO_PUBLIC_MEDUSA_URL !== "http://127.0.0.1:19081"
  )
    return false;
  try {
    const db = new URL(env.DATABASE_URL ?? "");
    return (
      db.protocol === "postgres:" &&
      db.hostname === "127.0.0.1" &&
      db.port === "15472" &&
      db.pathname === "/agestyles_mercur_lab"
    );
  } catch {
    return false;
  }
}
const canView = (right: unknown): right is Exclude<Right, "none"> =>
  right === "view" || right === "edit" || right === "manage";
const id = (v: unknown) => typeof v === "string" && /^[\w-]{1,160}$/.test(v);
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
export const LAB_PRODUCT_MAX_SOURCE_BYTES = 4 * 1024 * 1024;
export const LAB_PRODUCT_MAX_ROWS = 1000;

export function authorizeLabProduct(
  req: Pick<
    LabProductRequest,
    "auth_context" | "seller_context" | "permissions" | "permissions_enforced"
  >,
) {
  const memberId = req.auth_context?.actor_id;
  const sellerId = req.seller_context?.seller_id;
  if (!id(memberId) || !id(sellerId)) throw new LabProductError(401, "unauthorized");
  const rights = req.permissions;
  // Initial lab contract: only fully entitled roles may call the combined legacy commercial reader.
  // Mixed roles are rejected *before* price or stock access: no hidden facts or inferred permissions.
  if (
    req.permissions_enforced !== true ||
    !canView(rights?.products) ||
    !canView(rights?.offers) ||
    !canView(rights?.inventory_items)
  )
    throw new LabProductError(403, "full-commercial-permissions-required");
  return {
    sellerId: sellerId as string,
    memberId: memberId as string,
    products: rights.products,
    offers: rights.offers,
    inventory: rights.inventory_items,
    permissionsEnforced: true as const,
  };
}
export async function readLabProductSession(req: LabProductRequest, regionId: string, key: string) {
  if (!productLabEnabled(process.env)) throw new LabProductError(404, "not-found");
  const actor = authorizeLabProduct(req);
  if (!id(regionId) || !/^pk_[\w-]{1,240}$/.test(key))
    throw new LabProductError(400, "invalid-public-context");
  const start = performance.now();
  const budget = () => {
    if (performance.now() - start > 10000) throw new LabProductError(503, "source-budget-exceeded");
  };
  const service = teams(req.scope);
  const checked = async () => {
    const matches = await service.listSellerMembers({
      seller_id: actor.sellerId,
      member_id: actor.memberId,
    });
    if (
      matches.length !== 1 ||
      matches[0]?.seller_id !== actor.sellerId ||
      matches[0]?.member_id !== actor.memberId ||
      !id(matches[0]?.id)
    )
      throw new LabProductError(403, "membership-not-verified");
    return matches[0]!;
  };
  const membership = await checked();
  const native = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const port: ProductReadPort = async (input) =>
    (await native.graph(input as Parameters<typeof native.graph>[0])) as unknown as Awaited<
      ReturnType<ProductReadPort>
    >;
  // Reject a malformed/revoked/foreign channel key or nonexistent region before private queries.
  const [{ data: keys }, { data: regions }] = await Promise.all([
    native.graph({
      entity: "api_key",
      fields: ["id", "revoked_at", "sales_channels_link.sales_channel_id"],
      filters: { token: key, type: "publishable" },
    }),
    native.graph({
      entity: "region",
      fields: ["id", "currency_code"],
      filters: { id: regionId },
    }),
  ]);
  try {
    verifiedPublicContext(keys as Row[], regions as Row[], regionId);
  } catch {
    throw new LabProductError(400, "invalid-public-context");
  }
  const db = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Parameters<
    typeof readCompactProductSql
  >[0];
  const compact = await readCompactProductSql(db, actor.sellerId, LAB_PRODUCT_MAX_ROWS);
  budget();
  if (compact.bytes > LAB_PRODUCT_MAX_SOURCE_BYTES)
    throw new LabProductError(503, "source-budget-exceeded");
  const productIds = compact.data.map((p) => p.id);
  const ownRows: Row[] = [];
  for (let i = 0; i < productIds.length; i += 100) {
    const batch = productIds.slice(i, i + 100);
    const read = await readProductGraphPages(
      port,
      "offer",
      ["id", "seller_id", "product_id", "variant_id", "sku"],
      { seller_id: actor.sellerId, product_id: batch },
      100,
      2000,
    );
    assert(read.complete, "Incomplete own offers");
    assert(
      read.data.every(
        (r) => r.seller_id === actor.sellerId && batch.includes(String(r.product_id)),
      ),
      "Foreign own offer",
    );
    ownRows.push(...read.data);
    if (ownRows.length > LAB_PRODUCT_MAX_ROWS * 6)
      throw new LabProductError(503, "source-budget-exceeded");
    budget();
  }
  const publicAndPrivateStart = performance.now();
  const [publicSource, privateRows, discountRows] = await Promise.all([
    readDirectPublicOffers(req.scope, key, regionId, actor.sellerId, productIds),
    storeOffers(req.scope, actor.sellerId),
    readDiscounts(req.scope, { seller_id: actor.sellerId }),
  ]);
  const privatePublicMs = performance.now() - publicAndPrivateStart;
  budget();
  if (
    bytes(privateRows) + bytes(discountRows) + publicSource.resultBytes + compact.bytes >
    LAB_PRODUCT_MAX_SOURCE_BYTES
  )
    throw new LabProductError(503, "source-budget-exceeded");
  const ownByVariant = new Map(ownRows.map((o) => [String(o.variant_id), o]));
  const provenDraftIds = new Set<string>();
  const privateByVariant = new Map(privateRows.map((r) => [r.variant_id, r]));
  // storeOffers' unpricedDraftStock only returns native draft inventory after checking exact
  // seller assignment, item owner and seller locations; also require compact proven authorship.
  for (const p of compact.data) {
    for (const v of p.variants) {
      const own = ownByVariant.get(v.id);
      assert((v.offerCount === 1) === Boolean(own), "Compact vs own offer disagreement");
      if (
        p.status === "draft" &&
        p.authored &&
        v.offerCount === 0 &&
        privateByVariant.get(v.id)?.product_id === p.id &&
        privateByVariant.get(v.id)?.price === null &&
        privateByVariant.get(v.id)?.available != null
      )
        provenDraftIds.add(v.id);
    }
  }
  const sales = discountRows.flatMap(({ product_id, price, sale }) =>
    sale && sale.amount < price
      ? [{ product_id, starts_at: sale.starts_at, ends_at: sale.ends_at }]
      : [],
  );
  const facts = assembleCompactCommercial(compact.data, actor.sellerId, {
    ownGraph: ownRows,
    publicRows: publicSource.rows,
    privateRows,
    nativeDraftVariantIds: provenDraftIds,
    sales,
    currency: publicSource.currency,
    complete: true,
  });
  const identity: ProductReadIdentity = {
    ...actor,
    membershipId: membership.id,
    regionId: publicSource.regionId,
    currency: publicSource.currency,
    channelId: publicSource.channelId,
  };
  const session = createProductReadSession({
    identity,
    scope: compactSessionScope(compact.data, identity),
    source: compactReadSource(compact.data, actor.sellerId, facts.variants, facts.commercial),
    exportFacts: privateRows,
  });
  if (session.sourceBytes > LAB_PRODUCT_MAX_SOURCE_BYTES)
    throw new LabProductError(503, "source-budget-exceeded");
  const verifyMembership = async () => {
    budget();
    const after = await checked();
    if (
      after.id !== membership.id ||
      after.role_id !== membership.role_id ||
      after.is_owner !== membership.is_owner
    )
      throw new LabProductError(403, "membership-changed");
  };
  return {
    identity,
    session,
    verifyMembership,
    budget,
    readProducts: async (ids: string[], fields: string[]) => {
      const { data } = await native.graph({
        entity: "product",
        fields,
        filters: { id: ids },
      });
      budget();
      return data as Row[];
    },
    diagnostic: () => {
      const mem = process.memoryUsage();
      return {
        totalMs: performance.now() - start,
        compactMs: compact.elapsedMs,
        compactBytes: compact.bytes,
        ownRows: ownRows.length,
        ownGraphBytes: bytes(ownRows),
        privatePublicMs,
        publicMs: publicSource.elapsedMs,
        publicRows: publicSource.rows.length,
        publicGraphBytes: publicSource.graphBytes,
        privateBytes: bytes(privateRows),
        sourceBytes: session.sourceBytes,
        buildMs: session.buildMs,
        prepareMs: session.prepareMs,
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
      };
    },
  };
}
