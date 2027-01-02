import type {
  CatalogProduct,
  InventoryItem,
  InventoryOffer,
} from "@agestyles/domain/inventory-analysis" with { "resolution-mode": "import" };
import { basePrice, type OfferPrice } from "./product-sale-rules";
import {
  inventoryPage,
  InventoryProjectionError,
  type InventoryScope,
  type InventorySourceRow,
  type InventoryPageQuery,
} from "./inventory-page-rules";

/** Inert reader. Only the future authenticated route may construct context from Medusa.
 * Graph paging/completeness must be proven against the real adapter before enabling a route.
 */
type Right = InventoryScope["inventory"];
type Context = {
  actorId?: string;
  actorType?: string;
  sellerId?: string;
  sellerMemberId?: string;
  permissionsEnforced?: boolean;
  permissions?: Record<string, string | undefined>;
};
type Membership = { id: string; seller_id: string; member_id: string };
type Row = Record<string, unknown>;
type GraphPage = { data: Row[]; metadata?: { count?: number; skip?: number } };
export type InventoryReaderPorts = {
  listSellerMembers(filters: {
    id: string;
    seller_id: string;
    member_id: string;
  }): Promise<Membership[]>;
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
    pagination: { skip: number; take: number; order: Record<string, "ASC"> };
  }): Promise<GraphPage>;
};
const pageSize = 200;
const maxRows = 20000;
const canView = (right: Right) => right === "view" || right === "edit" || right === "manage";
const asRight = (right?: string): Right =>
  right === "view" || right === "edit" || right === "manage" ? right : "none";
const id = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const records = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((row): row is Row => !!row && typeof row === "object") : [];
const object = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

export async function readInventoryPage(
  ctx: Context,
  ports: InventoryReaderPorts,
  query: InventoryPageQuery,
) {
  const { actorId, sellerId, sellerMemberId } = ctx;
  if (!actorId || !sellerId || !sellerMemberId || ctx.actorType !== "member")
    throw new InventoryProjectionError("unauthorized");
  const inventory = asRight(ctx.permissions?.inventory_items);
  const products = asRight(ctx.permissions?.products);
  const offers = asRight(ctx.permissions?.offers);
  if (ctx.permissionsEnforced !== true || !canView(inventory))
    throw new InventoryProjectionError("forbidden");
  const memberships = await ports.listSellerMembers({
    id: sellerMemberId,
    seller_id: sellerId,
    member_id: actorId,
  });
  if (
    memberships.length !== 1 ||
    memberships[0].id !== sellerMemberId ||
    memberships[0].seller_id !== sellerId ||
    memberships[0].member_id !== actorId
  )
    throw new InventoryProjectionError("forbidden");
  // Medusa's API compiles to CommonJS; the shared domain is ESM.
  const {
    catalogIndex,
    levelFact,
    inventorySearch,
    admits,
    totals,
    inventoryFacetChoices,
    breakdown,
  } = await import("@agestyles/domain/inventory-analysis");
  const reason: { value?: "limit" | "source-unavailable" | "inconsistent-source" } = {};
  const partial = (value: NonNullable<typeof reason.value>) => {
    // Incomplete data is not represented as an exact store total.
    reason.value ??= value;
  };
  async function read(entity: string, fields: string[], filters: Row) {
    const orderKey =
      entity === "inventory_item_seller"
        ? "inventory_item_id"
        : entity === "stock_location_seller"
          ? "stock_location_id"
          : entity === "product_seller"
            ? "product_id"
            : "id";
    const result: Row[] = [];
    let expected: number | undefined;
    for (let skip = 0; skip < maxRows; skip += pageSize) {
      const page = await ports.graph({
        entity,
        fields,
        filters,
        pagination: { skip, take: pageSize, order: { [orderKey]: "ASC" } },
      });
      if (page.data.length > pageSize) {
        partial("inconsistent-source");
        break;
      }
      const count = page.metadata?.count;
      if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
        // No verified pagination contract; retain the first bounded page only.
        result.push(...page.data);
        partial("source-unavailable");
        break;
      }
      if (
        (page.metadata?.skip !== undefined && page.metadata.skip !== skip) ||
        (expected !== undefined && count !== expected) ||
        page.data.length !== Math.min(pageSize, Math.max(0, count - skip))
      ) {
        partial("inconsistent-source");
        break;
      }
      expected = count;
      result.push(...page.data);
      if (skip + pageSize >= count) break;
      if (skip + pageSize >= maxRows) partial("limit");
    }
    return result;
  }
  const owned = (links: Row[], key: string) => {
    const result = new Set<string>();
    for (const row of links) {
      const value = id(row[key]);
      if (row.seller_id !== sellerId || !value || result.has(value)) {
        partial("inconsistent-source");
        continue;
      }
      result.add(value);
    }
    return result;
  };
  async function batches(entity: string, fields: string[], ids: ReadonlySet<string>) {
    const result: Row[] = [];
    const values = [...ids].sort();
    for (let offset = 0; offset < values.length; offset += pageSize) {
      result.push(...(await read(entity, fields, { id: values.slice(offset, offset + pageSize) })));
      if (result.length > maxRows) {
        partial("limit");
        return result.slice(0, maxRows);
      }
    }
    return result;
  }
  const [itemLinks, warehouseLinks] = await Promise.all([
    read("inventory_item_seller", ["seller_id", "inventory_item_id"], { seller_id: sellerId }),
    read("stock_location_seller", ["seller_id", "stock_location_id"], { seller_id: sellerId }),
  ]);
  const itemIds = owned(itemLinks, "inventory_item_id");
  const warehouseIds = owned(warehouseLinks, "stock_location_id");
  const itemFields = [
    "id",
    "sku",
    "title",
    "location_levels.location_id",
    "location_levels.stocked_quantity",
    "location_levels.reserved_quantity",
    ...(canView(products)
      ? ["variants.id", "variants.sku", "variants.title", "variants.product.id"]
      : []),
  ];
  const [items, warehouses, productLinks, creations, offerRows] = await Promise.all([
    batches("inventory_item", itemFields, itemIds),
    batches("stock_location", ["id", "name"], warehouseIds),
    canView(products)
      ? read("product_seller", ["seller_id", "product_id"], { seller_id: sellerId })
      : Promise.resolve([]),
    canView(products)
      ? read("product_change_action", ["id", "product_id", "product_change.created_by", "action"], {
          action: "PRODUCT_ADD",
          product_change: { created_by: sellerId },
        })
      : Promise.resolve([]),
    canView(offers) || canView(products)
      ? read(
          "offer",
          [
            "id",
            "seller_id",
            "variant_id",
            "product_id",
            ...(canView(offers) ? ["sku"] : []),
            "inventory_item_link.inventory_item_id",
            "inventory_item_link.required_quantity",
            ...(canView(offers)
              ? [
                  "prices.id",
                  "prices.amount",
                  "prices.currency_code",
                  "prices.min_quantity",
                  "prices.max_quantity",
                  "prices.price_rules.attribute",
                  "prices.price_rules.value",
                ]
              : []),
          ],
          { seller_id: sellerId },
        )
      : Promise.resolve([]),
  ]);
  const productIds = owned(productLinks, "product_id");
  for (const creation of creations) {
    const productId = id(creation.product_id);
    if (
      creation.action !== "PRODUCT_ADD" ||
      object(creation.product_change)?.created_by !== sellerId ||
      !productId
    ) {
      partial("inconsistent-source");
      continue;
    }
    productIds.add(productId);
  }
  // Offer alone must not associate an inventory item by SKU. Use its exact inventory link.
  const offerByItem = new Map<string, Row[]>();
  const offerIdCounts = new Map<string, number>();
  for (const row of offerRows) {
    const offerId = id(row.id);
    if (offerId) offerIdCounts.set(offerId, (offerIdCounts.get(offerId) ?? 0) + 1);
  }
  for (const row of offerRows) {
    const links = Array.isArray(row.inventory_item_link)
      ? records(row.inventory_item_link)
      : object(row.inventory_item_link)
        ? [object(row.inventory_item_link)!]
        : [];
    const itemId = links.length === 1 ? id(links[0].inventory_item_id) : undefined;
    if (
      row.seller_id !== sellerId ||
      !id(row.id) ||
      offerIdCounts.get(id(row.id)!) !== 1 ||
      !itemId ||
      !itemIds.has(itemId) ||
      Number(links[0]?.required_quantity ?? 1) !== 1 ||
      !id(row.variant_id) ||
      !id(row.product_id)
    ) {
      partial("inconsistent-source");
      continue;
    }
    const matched = offerByItem.get(itemId) ?? [];
    matched.push(row);
    offerByItem.set(itemId, matched);
  }
  // Mercur creates its own inventory item for an offer; the native variant association may be
  // absent. Verify the exact offer variant independently before using product metadata.
  const requestedVariants = new Set<string>();
  if (canView(products))
    for (const candidates of offerByItem.values()) {
      if (candidates.length === 1) requestedVariants.add(id(candidates[0].variant_id)!);
    }
  const fetchedVariants = await batches(
    "product_variant",
    ["id", "product_id", "title", "sku"],
    requestedVariants,
  );
  const variantById = new Map<string, Row>();
  const ambiguousVariants = new Set<string>();
  for (const row of fetchedVariants) {
    const variantId = id(row.id);
    if (!variantId || !requestedVariants.has(variantId) || !id(row.product_id)) {
      partial("inconsistent-source");
      continue;
    }
    if (variantById.has(variantId) || ambiguousVariants.has(variantId)) {
      variantById.delete(variantId);
      ambiguousVariants.add(variantId);
      partial("inconsistent-source");
      continue;
    }
    variantById.set(variantId, row);
  }
  if (variantById.size !== requestedVariants.size) partial("source-unavailable");
  const names = new Map<string, string>();
  const ambiguousWarehouses = new Set<string>();
  for (const row of warehouses) {
    const warehouseId = id(row.id);
    if (!warehouseId || !warehouseIds.has(warehouseId)) {
      partial("inconsistent-source");
      continue;
    }
    if (names.has(warehouseId) || ambiguousWarehouses.has(warehouseId)) {
      names.delete(warehouseId);
      ambiguousWarehouses.add(warehouseId);
      partial("inconsistent-source");
      continue;
    }
    names.set(warehouseId, id(row.name) ?? "Almacén");
  }
  const explicitProductIds = new Set(productIds);
  const itemCounts = new Map<string, number>();
  for (const row of items) {
    const itemId = id(row.id);
    if (itemId) itemCounts.set(itemId, (itemCounts.get(itemId) ?? 0) + 1);
  }
  const seenItems = new Set<string>();
  const safeItems = items.flatMap((row) => {
    const itemId = id(row.id);
    if (!itemId || !itemIds.has(itemId) || itemCounts.get(itemId) !== 1 || seenItems.has(itemId)) {
      partial("inconsistent-source");
      return [];
    }
    seenItems.add(itemId);
    const variants = canView(products) ? records(row.variants) : [];
    const exact = variants.filter((v) => id(v.id) && id(object(v.product)?.id));
    // Cannot pick a variant when the same item represents several different variants.
    const nativeAmbiguous = variants.length > 1 || exact.length !== variants.length;
    if (nativeAmbiguous) partial("inconsistent-source");
    const nativeVariant = variants.length === 1 && exact.length === 1 ? exact[0] : undefined;
    const nativeProduct = id(object(nativeVariant?.product)?.id);
    const candidates = offerByItem.get(itemId) ?? [];
    const offer = candidates.length === 1 ? candidates[0] : undefined;
    if (candidates.length > 1) partial("inconsistent-source");
    const offeredVariant =
      offer && canView(products) ? variantById.get(id(offer.variant_id)!) : undefined;
    const alignedOffer =
      offer &&
      (!canView(products) ||
        (!nativeAmbiguous &&
          offeredVariant &&
          offeredVariant.product_id === offer.product_id &&
          (!nativeVariant ||
            (nativeVariant.id === offeredVariant.id &&
              nativeProduct === offeredVariant.product_id))))
        ? offer
        : undefined;
    if (offer && !alignedOffer) partial("inconsistent-source");
    // Prefer a verified exact offer link; never choose a product by a shared/colliding SKU.
    const verifiedOffered = alignedOffer && offeredVariant;
    const v =
      nativeAmbiguous || candidates.length > 1 || (offer && !alignedOffer)
        ? undefined
        : (verifiedOffered ?? nativeVariant);
    const productId = verifiedOffered ? id(verifiedOffered.product_id) : id(object(v?.product)?.id);
    const allowedProduct =
      productId && v && (explicitProductIds.has(productId) || !!verifiedOffered)
        ? productId
        : undefined;
    if (allowedProduct) productIds.add(allowedProduct);
    const item: InventoryItem = {
      id: itemId,
      sku: id(row.sku),
      ...(allowedProduct && v
        ? {
            variants: [
              {
                id: id(v.id),
                sku: id(v.sku),
                title: id(v.title),
                product: { id: allowedProduct },
              },
            ],
          }
        : {}),
    };
    // Graph projection is not an authorization boundary. Reject explicitly foreign offer_id
    // rules and do not choose an arbitrary base price if several valid candidates survive.
    const candidatesPrice: OfferPrice[] = [];
    if (alignedOffer && canView(offers)) {
      for (const raw of records(alignedOffer.prices)) {
        if (raw.price_rules != null && !Array.isArray(raw.price_rules)) {
          partial("inconsistent-source");
          continue;
        }
        const rules = records(raw.price_rules);
        if (Array.isArray(raw.price_rules) && raw.price_rules.length !== rules.length) {
          partial("inconsistent-source");
          continue;
        }
        if (rules.some((rule) => rule.attribute === "offer_id" && rule.value !== alignedOffer.id)) {
          partial("inconsistent-source");
          continue;
        }
        const base = basePrice([raw as OfferPrice]);
        if (base) candidatesPrice.push(base);
      }
    }
    if (candidatesPrice.length > 1) partial("inconsistent-source");
    const price = candidatesPrice.length === 1 ? candidatesPrice[0] : undefined;
    const rawAmount: unknown = price?.amount;
    const parsedAmount =
      typeof rawAmount === "number" || (typeof rawAmount === "string" && rawAmount.trim() !== "")
        ? Number(rawAmount)
        : NaN;
    const amount = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : null;
    if (price && amount === null) partial("inconsistent-source");
    const ownOffer: InventoryOffer | undefined = alignedOffer
      ? {
          product_id: id(alignedOffer.product_id)!,
          variant_id: id(alignedOffer.variant_id)!,
          sku: canView(offers) ? (id(alignedOffer.sku) ?? null) : null,
          price: amount,
          currency_code: price?.currency_code ?? "",
          available: null,
        }
      : undefined;
    return [{ row, item, allowedProduct, ownOffer }];
  });
  if (seenItems.size !== itemIds.size || names.size !== warehouseIds.size)
    partial("source-unavailable");
  const referenced = new Set(
    safeItems.flatMap(({ allowedProduct }) => (allowedProduct ? [allowedProduct] : [])),
  );
  const catalogRows = await batches(
    "product",
    [
      "id",
      "title",
      "status",
      "thumbnail",
      "categories.name",
      "variants.id",
      "variants.title",
      "variants.sku",
      "product_attribute_values.name",
      "product_attribute_values.attribute.name",
    ],
    referenced,
  );
  const catalog = new Map<string, CatalogProduct>();
  const ambiguousProducts = new Set<string>();
  for (const row of catalogRows) {
    const productId = id(row.id);
    if (!productId || !referenced.has(productId)) {
      partial("inconsistent-source");
      continue;
    }
    if (catalog.has(productId) || ambiguousProducts.has(productId)) {
      catalog.delete(productId);
      ambiguousProducts.add(productId);
      partial("inconsistent-source");
      continue;
    }
    catalog.set(productId, row as CatalogProduct);
  }
  if (catalog.size !== referenced.size) partial("source-unavailable");
  const sourceRows: InventorySourceRow[] = [];
  for (const { row, item, allowedProduct, ownOffer } of safeItems) {
    const p = allowedProduct && catalog.get(allowedProduct);
    // Per-item index uses one exact offer only, never a global SKU fallback.
    const privateOffer = p && ownOffer && ownOffer.product_id === p.id ? [ownOffer] : [];
    const facts = catalogIndex(
      p ? [p] : [],
      privateOffer,
    )(p ? item : { id: item.id, sku: item.sku });
    const ownPrice =
      ownOffer?.currency_code === "usd" &&
      typeof ownOffer.price === "number" &&
      Number.isFinite(ownOffer.price) &&
      ownOffer.price >= 0
        ? ownOffer.price
        : null;
    const validLevels = new Map<string, Row>();
    const ambiguousLevels = new Set<string>();
    for (const level of records(row.location_levels)) {
      const locationId = id(level.location_id);
      if (!locationId || !warehouseIds.has(locationId)) continue;
      if (validLevels.has(locationId) || ambiguousLevels.has(locationId)) {
        ambiguousLevels.add(locationId);
        validLevels.delete(locationId);
        partial("inconsistent-source");
        continue;
      }
      validLevels.set(locationId, level);
    }
    const list: [string | undefined, Row][] = validLevels.size
      ? [...validLevels]
      : [[undefined, {}]];
    for (const [locationId, level] of list) {
      if (sourceRows.length >= maxRows) {
        partial("limit");
        break;
      }
      const field = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
      const physical = field(level.stocked_quantity);
      const reserved = field(level.reserved_quantity);
      // Absent reserved quantity is not assumed zero in the reader's unverified source.
      if (locationId && (physical === undefined || reserved === undefined))
        partial("inconsistent-source");
      const fact = levelFact(
        { ...facts.fields, productId: p ? p.id : undefined, price: ownPrice },
        {
          location_id: locationId,
          stocked_quantity: physical !== undefined && reserved !== undefined ? physical : undefined,
          reserved_quantity: reserved,
          location: locationId ? { name: names.get(locationId) } : undefined,
        },
      );
      sourceRows.push({
        sellerId,
        inventoryItemId: item.id,
        locationId,
        title: facts.name?.product
          ? [facts.name.product, facts.name.variant].filter(Boolean).join(" · ")
          : item.sku || "Artículo",
        sku: facts.sku,
        name: facts.name,
        inventorySku: item.sku,
        catalogSkus: p ? item.variants?.flatMap((v) => (v.sku ? [v.sku] : [])) : undefined,
        publicIdentity: { title: item.sku || "Artículo", sku: item.sku ?? "" },
        priceSellerId: ownOffer ? sellerId : undefined,
        fact,
      });
    }
  }
  const scope: InventoryScope = {
    sellerId,
    memberId: actorId,
    permissionsEnforced: true,
    inventory,
    products,
    offers,
    itemIds,
    warehouseIds,
    productIds,
    publicProductIds: new Set(),
  };
  return inventoryPage(
    scope,
    {
      rows: sourceRows,
      complete: !reason.value,
      partialReason: reason.value,
    },
    query,
    {
      search: inventorySearch,
      admits,
      totals,
      facets: inventoryFacetChoices,
      breakdown,
    },
  );
}
