import { InventoryProjectionError } from "./inventory-page-rules";
import { ownedInventoryBasePrice } from "./inventory-offer-price";

/** Inert narrower read for legacy Inventory, not a route. Caller provides server-derived context. */
type Row = Record<string, unknown>;
export type SummaryContext = {
  actorId?: string;
  actorType?: string;
  sellerId?: string;
  sellerMemberId?: string;
  permissionsEnforced?: boolean;
  permissions?: Record<string, string | undefined>;
};
type Member = { id: string; seller_id: string; member_id: string };
export type SummaryPorts = {
  listSellerMembers(filters: {
    id: string;
    seller_id: string;
    member_id: string;
  }): Promise<Member[]>;
  graph(input: {
    entity: string;
    fields: string[];
    filters: Row;
    pagination: { skip: number; take: number; order: Record<string, "ASC"> };
  }): Promise<{ data: Row[]; metadata?: { count?: number; skip?: number } }>;
};
export const MAX_SUMMARY_ITEMS = 2000;
const batchSize = 100;
const canView = (right: unknown) => right === "view" || right === "edit" || right === "manage";
const id = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const object = (v: unknown): Row | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : undefined;

export function validateInventorySummaryIds(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > MAX_SUMMARY_ITEMS)
    throw new InventoryProjectionError("invalid-query");
  const ids = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "string" || !/^iitem_[A-Za-z0-9_-]{1,80}$/.test(raw) || ids.has(raw))
      throw new InventoryProjectionError("invalid-query");
    ids.add(raw);
  }
  return [...ids];
}

type ItemSummary =
  | { inventoryItemId: string; state: "no-offer" | "unknown"; price: null }
  | {
      inventoryItemId: string;
      state: "offer";
      sku: string | null;
      price: number | null;
      currencyCode: "usd";
      productId?: string;
      variantId?: string;
    };
type PartialReason = "inconsistent-source" | "source-unavailable" | "limit";
export async function readInventoryOfferSummary(
  ctx: SummaryContext,
  ports: SummaryPorts,
  input: unknown,
) {
  const { actorId, sellerId, sellerMemberId } = ctx;
  if (!actorId || ctx.actorType !== "member" || !sellerId || !sellerMemberId)
    throw new InventoryProjectionError("unauthorized");
  if (
    ctx.permissionsEnforced !== true ||
    !canView(ctx.permissions?.inventory_items) ||
    !canView(ctx.permissions?.offers)
  )
    throw new InventoryProjectionError("forbidden");
  const ids = validateInventorySummaryIds(input);
  const linked = await ports.listSellerMembers({
    id: sellerMemberId,
    seller_id: sellerId,
    member_id: actorId,
  });
  if (
    linked.length !== 1 ||
    linked[0].id !== sellerMemberId ||
    linked[0].seller_id !== sellerId ||
    linked[0].member_id !== actorId
  )
    throw new InventoryProjectionError("forbidden");
  const products = canView(ctx.permissions?.products);
  const reason: { value?: PartialReason } = {};
  const partial = (value: PartialReason) => {
    reason.value ??= value;
  };
  const partition = (rows: string[]) =>
    Array.from({ length: Math.ceil(rows.length / batchSize) }, (_, i) =>
      rows.slice(i * batchSize, (i + 1) * batchSize),
    );
  const batches = partition(ids);
  // Every item must be authorized, even if it has no offer. Do not reveal whether a foreign
  // or stale ID exists. Unexpected link rows never enrich the caller's selection.
  for (const batch of batches) {
    const result = await ports.graph({
      entity: "inventory_item_seller",
      fields: ["seller_id", "inventory_item_id"],
      filters: { seller_id: sellerId, inventory_item_id: batch },
      pagination: { skip: 0, take: batch.length + 1, order: { inventory_item_id: "ASC" } },
    });
    const seen = new Set<string>();
    let inconsistent = false;
    for (const row of result.data) {
      const itemId = id(row.inventory_item_id);
      if (row.seller_id !== sellerId || !itemId || !batch.includes(itemId) || seen.has(itemId)) {
        inconsistent = true;
        continue;
      }
      seen.add(itemId);
    }
    // Genuine absent link is generic denial; metadata/over-return ambiguity fails closed.
    if (seen.size !== batch.length) throw new InventoryProjectionError("forbidden");
    if (
      inconsistent ||
      result.metadata?.count !== batch.length ||
      (result.metadata?.skip !== undefined && result.metadata.skip !== 0)
    ) {
      partial(result.metadata?.count === undefined ? "source-unavailable" : "inconsistent-source");
    }
  }
  if (reason.value)
    return {
      complete: false as const,
      partialReason: reason.value,
      items: ids.map((inventoryItemId) => ({
        inventoryItemId,
        state: "unknown" as const,
        price: null,
      })),
    };
  const invalidItems = new Set<string>();
  const provenNoOffer = new Set<string>();
  const byItem = new Map<string, Row[]>();
  const offerIds = new Map<string, Set<string>>();
  const fields = [
    "id",
    "seller_id",
    "sku",
    "product_id",
    "variant_id",
    "inventory_item_link.inventory_item_id",
    "inventory_item_link.required_quantity",
    "prices.id",
    "prices.amount",
    "prices.currency_code",
    "prices.min_quantity",
    "prices.max_quantity",
    "prices.price_rules.attribute",
    "prices.price_rules.value",
  ];
  for (const batch of batches) {
    const result = await ports.graph({
      entity: "offer",
      fields,
      filters: { seller_id: sellerId, inventory_item_link: { inventory_item_id: batch } },
      pagination: { skip: 0, take: batch.length + 1, order: { id: "ASC" } },
    });
    const count = result.metadata?.count;
    if (
      count === undefined ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > batch.length ||
      result.data.length !== count ||
      (result.metadata?.skip !== undefined && result.metadata.skip !== 0)
    ) {
      partial(
        count === undefined
          ? "source-unavailable"
          : count > batch.length
            ? "limit"
            : "inconsistent-source",
      );
      for (const itemId of batch) invalidItems.add(itemId);
      continue;
    }
    let suspect = false;
    const rows: { itemId: string; offerId: string; row: Row }[] = [];
    for (const row of result.data) {
      const links = Array.isArray(row.inventory_item_link)
        ? row.inventory_item_link.map(object)
        : [object(row.inventory_item_link)];
      const itemId = links.length === 1 ? id(links[0]?.inventory_item_id) : undefined,
        offerId = id(row.id);
      if (
        row.seller_id !== sellerId ||
        !itemId ||
        !batch.includes(itemId) ||
        !offerId ||
        !id(row.product_id) ||
        !id(row.variant_id) ||
        Number(links[0]?.required_quantity ?? 1) !== 1
      ) {
        suspect = true;
        continue;
      }
      rows.push({ itemId, offerId, row });
    }
    if (suspect) {
      // A nested filter which silently over-returns must not be trusted for no-offer/uniqueness.
      partial("inconsistent-source");
      for (const itemId of batch) invalidItems.add(itemId);
      continue;
    }
    for (const itemId of batch) provenNoOffer.add(itemId);
    for (const { itemId, offerId, row } of rows) {
      provenNoOffer.delete(itemId);
      const found = byItem.get(itemId) ?? [];
      found.push(row);
      byItem.set(itemId, found);
      const seen = offerIds.get(offerId) ?? new Set<string>();
      seen.add(itemId);
      offerIds.set(offerId, seen);
    }
  }
  // A duplicated offer identity spanning independent batches cannot pick arbitrary first.
  for (const itemIds of offerIds.values())
    if (itemIds.size > 1) {
      partial("inconsistent-source");
      for (const itemId of itemIds) invalidItems.add(itemId);
    }
  const items: ItemSummary[] = ids.map((inventoryItemId) => {
    const candidates = byItem.get(inventoryItemId) ?? [];
    if (candidates.length > 1) {
      partial("inconsistent-source");
      invalidItems.add(inventoryItemId);
    }
    if (invalidItems.has(inventoryItemId))
      return { inventoryItemId, state: "unknown", price: null };
    if (!candidates.length) {
      if (provenNoOffer.has(inventoryItemId))
        return { inventoryItemId, state: "no-offer", price: null };
      partial("source-unavailable");
      return { inventoryItemId, state: "unknown", price: null };
    }
    const offer = candidates[0];
    const { price, inconsistent } = ownedInventoryBasePrice(id(offer.id)!, offer.prices);
    if (inconsistent) partial("inconsistent-source");
    return {
      inventoryItemId,
      state: "offer",
      sku: id(offer.sku) ?? null,
      price,
      currencyCode: "usd",
      ...(products ? { productId: id(offer.product_id)!, variantId: id(offer.variant_id)! } : {}),
    };
  });
  return {
    complete: !reason.value,
    ...(reason.value ? { partialReason: reason.value } : {}),
    items,
  };
}
