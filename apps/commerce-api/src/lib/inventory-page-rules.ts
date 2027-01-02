/** Inert projection contract for a future seller inventory endpoint (AG-318).
 * The caller must first verify ownership and permissions with the authenticated adapter.
 * This module accepts only the resulting scope and normalized rows, not an HTTP request.
 * No database access, caching, mutations or dependency on a UI package.
 */
export const INVENTORY_PAGE_LIMIT = 40;
export const inventoryDimensions = [
  "kind",
  "size",
  "brand",
  "color",
  "category",
  "warehouse",
  "status",
  "activity",
  "quality",
] as const;
export type InventoryDimension = (typeof inventoryDimensions)[number];
export type InventoryFilters = Partial<Record<InventoryDimension, string>> & {
  min?: string;
  max?: string;
};
export type InventoryFact = Record<InventoryDimension, string> & {
  productId?: string;
  price: number | null;
  physical: number | null;
  reserved: number | null;
  available: number | null;
};
export type StockState = "empty" | "low" | "available" | "unknown";
export type StockFilter = StockState | "all";
type Right = "view" | "edit" | "manage" | "none";
type Identity = { title: string; sku: string; productId?: string };
export type InventoryProductName = {
  id: string;
  product: string;
  variant: string | null;
  thumbnail?: string | null;
};

/** IDs and public product identity come from independently verified, seller-scoped reads.
 * A future gateway must not populate any of this from query/body identifiers.
 */
export type InventoryScope = {
  sellerId: string;
  memberId: string;
  permissionsEnforced: boolean;
  inventory: Right;
  products: Right;
  offers: Right;
  itemIds: ReadonlySet<string>;
  warehouseIds: ReadonlySet<string>;
  productIds: ReadonlySet<string>;
  publicProductIds: ReadonlySet<string>;
};

export type InventorySourceRow = {
  sellerId: string;
  inventoryItemId: string;
  locationId?: string;
  title: string;
  sku: string;
  inventorySku?: string;
  catalogSkus?: string[];
  /** Verified private catalog metadata, exposed only with product scope. */
  name?: InventoryProductName;
  /** A verified public name, SKU and optional public product ID. Never a private catalog fallback. */
  publicIdentity: Identity;
  priceSellerId?: string;
  fact: InventoryFact;
};
export type InventoryRow = {
  key: string;
  groupKey: string;
  inventoryItemId: string;
  locationId?: string;
  title: string;
  sku: string;
  name?: InventoryProductName;
  /** Search adapter sees only known identifiers of the authorized row. */
  item: { id: string; sku?: string; variants?: { sku: string }[] };
  fact: InventoryFact;
};
export type InventoryTotals = {
  physical: number;
  reserved: number;
  available: number;
  unknown: number;
  missingWarehouse: number;
  products: number;
  value: number;
  unpriced: number;
};
type Breakdown = InventoryTotals & { name: string; count: number };
type Choice = { value: string; count: number };

/** Adapter contract: the existing normalized search/facet/aggregation semantics are supplied once.
 * Tests use the real Negocio helper. Share that implementation before wiring an API route, rather
 * than keeping a second independent parser or duplicating business arithmetic.
 */
export type InventoryRules = {
  search(query: string): (row: InventoryRow) => boolean;
  admits(fact: InventoryFact, filters: InventoryFilters): boolean;
  totals(rows: InventoryRow[]): InventoryTotals;
  facets(rows: InventoryRow[], filters: InventoryFilters, dimension: InventoryDimension): Choice[];
  breakdown(rows: InventoryRow[], dimension: InventoryDimension): Breakdown[];
};
export type InventoryPageQuery = {
  q: string;
  filters: InventoryFilters;
  stock: StockFilter;
  facet: InventoryDimension;
  breakdown: InventoryDimension;
  offset: number;
  limit: number;
};
type InventorySource = {
  rows: InventorySourceRow[];
  complete: boolean;
  partialReason?: "limit" | "source-unavailable" | "inconsistent-source";
};
type ProjectionErrorCode = "unauthorized" | "forbidden" | "invalid-query" | "invalid-source";
export class InventoryProjectionError extends Error {
  readonly code: ProjectionErrorCode;
  constructor(code: ProjectionErrorCode) {
    super(code);
    this.name = "InventoryProjectionError";
    this.code = code;
  }
}
const canView = (right: Right) => right === "view" || right === "edit" || right === "manage";
const states: StockState[] = ["empty", "low", "available", "unknown"];
const stateOf = ({ available }: InventoryFact): StockState =>
  available === null ? "unknown" : available <= 0 ? "empty" : available <= 2 ? "low" : "available";

function assertScope(scope: InventoryScope) {
  if (!scope.sellerId || !scope.memberId) throw new InventoryProjectionError("unauthorized");
  if (!scope.permissionsEnforced || !canView(scope.inventory))
    throw new InventoryProjectionError("forbidden");
}
function assertQuery(query: InventoryPageQuery, prices: boolean) {
  if (
    typeof query.q !== "string" ||
    query.q.length > 120 ||
    !Number.isSafeInteger(query.offset) ||
    query.offset < 0 ||
    !Number.isSafeInteger(query.limit) ||
    query.limit < 1 ||
    query.limit > INVENTORY_PAGE_LIMIT ||
    (query.stock !== "all" && !states.includes(query.stock)) ||
    !inventoryDimensions.includes(query.facet) ||
    !inventoryDimensions.includes(query.breakdown)
  )
    throw new InventoryProjectionError("invalid-query");
  for (const [key, value] of Object.entries(query.filters)) {
    if (value !== undefined && (typeof value !== "string" || value.length > 160))
      throw new InventoryProjectionError("invalid-query");
    if (!inventoryDimensions.includes(key as InventoryDimension) && key !== "min" && key !== "max")
      throw new InventoryProjectionError("invalid-query");
  }
  if (!prices && (query.filters.min?.trim() || query.filters.max?.trim()))
    throw new InventoryProjectionError("forbidden");
}

/** Only already-authorized seller rows/warehouses proceed; erase unauthorized identity/price
 * before text search, filters, counts or aggregates can observe them. Unknown is never zero.
 */
function scopedRows(scope: InventoryScope, source: InventorySource): InventoryRow[] {
  const seen = new Set<string>();
  const rows: InventoryRow[] = [];
  for (const row of source.rows) {
    if (row.sellerId !== scope.sellerId || !scope.itemIds.has(row.inventoryItemId)) continue;
    if (row.locationId && !scope.warehouseIds.has(row.locationId)) continue;
    if (!row.inventoryItemId || row.locationId === "")
      throw new InventoryProjectionError("invalid-source");
    const key = JSON.stringify([row.inventoryItemId, row.locationId ?? null]);
    if (seen.has(key)) throw new InventoryProjectionError("invalid-source");
    seen.add(key);

    const ownProduct =
      canView(scope.products) && row.fact.productId && scope.productIds.has(row.fact.productId);
    const publicProduct =
      row.publicIdentity.productId && scope.publicProductIds.has(row.publicIdentity.productId)
        ? row.publicIdentity.productId
        : undefined;
    const productId = ownProduct ? row.fact.productId : publicProduct;
    const privateFact = row.fact;
    // Explicit whitelist prevents new source fields silently crossing the projection boundary.
    const fact: InventoryFact = {
      kind: ownProduct ? privateFact.kind : "Sin tipo",
      size: ownProduct ? privateFact.size : "Sin talla",
      brand: ownProduct ? privateFact.brand : "Sin marca",
      color: ownProduct ? privateFact.color : "Sin color",
      category: ownProduct ? privateFact.category : "Sin categoría",
      status: ownProduct ? privateFact.status : "Sin estado",
      warehouse: row.locationId ? privateFact.warehouse : "Sin almacén",
      activity: privateFact.activity,
      quality: row.locationId ? privateFact.quality : "Sin almacén",
      ...(productId ? { productId } : {}),
      price:
        canView(scope.offers) && row.priceSellerId === scope.sellerId ? privateFact.price : null,
      physical: row.locationId ? privateFact.physical : null,
      reserved: row.locationId ? privateFact.reserved : null,
      available: row.locationId ? privateFact.available : null,
    };
    const quantity = [fact.physical, fact.reserved, fact.available];
    if (
      quantity.some((value) => value !== null && (!Number.isFinite(value) || value < 0)) ||
      (fact.physical === null && (fact.reserved !== null || fact.available !== null)) ||
      (fact.physical !== null && (fact.reserved === null || fact.available === null)) ||
      (fact.physical !== null &&
        fact.available !== Math.max(0, fact.physical - (fact.reserved ?? 0))) ||
      (fact.price !== null && (!Number.isFinite(fact.price) || fact.price < 0))
    )
      throw new InventoryProjectionError("invalid-source");
    // When there is no valid location, no quantities survive from a malformed source.
    if (fact.physical === null && row.locationId) fact.quality = "Sin cantidad";
    rows.push({
      key,
      groupKey: productId ? "product:" + productId : "row:" + key,
      inventoryItemId: row.inventoryItemId,
      ...(row.locationId ? { locationId: row.locationId } : {}),
      title: ownProduct ? row.title : row.publicIdentity.title,
      sku: ownProduct ? row.sku : row.publicIdentity.sku,
      ...(ownProduct && row.name && row.name.id === productId
        ? {
            name: {
              id: row.name.id,
              product: row.name.product,
              variant: row.name.variant,
              ...(row.name.thumbnail !== undefined ? { thumbnail: row.name.thumbnail } : {}),
            },
          }
        : {}),
      item: {
        id: row.inventoryItemId,
        ...(row.inventorySku ? { sku: row.inventorySku } : {}),
        ...(ownProduct && row.catalogSkus
          ? { variants: row.catalogSkus.map((sku) => ({ sku })) }
          : {}),
      },
      fact,
    });
  }
  return rows;
}

const redactTotals = <T extends InventoryTotals>(totals: T, prices: boolean) => {
  if (prices) return totals;
  const { value, unpriced, ...allowed } = totals;
  // Deliberately omit both price-derived fields, not a misleading total of zero.
  return allowed;
};
const redactRow = (row: InventoryRow, prices: boolean) => {
  const { item, ...display } = row;
  if (prices) return display;
  const { price, ...fact } = row.fact;
  return { ...display, fact };
};

/** Source ordering is preserved and grouped before slicing. Caller must provide stable ordering
 * across requests; offset alone is not a snapshot. `complete` is the adapter's verified claim,
 * never inferred from the number of rows in this page.
 */
export function inventoryPage(
  scope: InventoryScope,
  source: InventorySource,
  query: InventoryPageQuery,
  rules: InventoryRules,
) {
  assertScope(scope);
  const prices = canView(scope.offers);
  assertQuery(query, prices);
  if (
    !source.complete &&
    !["limit", "source-unavailable", "inconsistent-source"].includes(source.partialReason ?? "")
  )
    throw new InventoryProjectionError("invalid-source");

  const authorized = scopedRows(scope, source);
  const searched = authorized.filter(rules.search(query.q));
  const matched = searched.filter(({ fact }) => rules.admits(fact, query.filters));
  const visible = matched.filter(
    ({ fact }) => query.stock === "all" || stateOf(fact) === query.stock,
  );
  const stockCounts = { all: matched.length, empty: 0, low: 0, available: 0, unknown: 0 };
  for (const { fact } of matched) stockCounts[stateOf(fact)]++;
  const facetRows = searched.filter(
    ({ fact }) => query.stock === "all" || stateOf(fact) === query.stock,
  );
  const groups = new Map<string, InventoryRow[]>();
  for (const row of visible) {
    const group = groups.get(row.groupKey) ?? [];
    if (!groups.has(row.groupKey)) groups.set(row.groupKey, group);
    group.push(row);
  }
  // Each page contains whole groups, not an arbitrary number of variant/location rows.
  const page = [...groups].slice(query.offset, query.offset + query.limit);
  return {
    groups: page.map(([key, rows]) => ({ key, rows: rows.map((row) => redactRow(row, prices)) })),
    matchedGroups: groups.size,
    matchedRecords: visible.length,
    loadedGroups: page.length,
    loadedRecords: authorized.length,
    stockCounts,
    totals: redactTotals(rules.totals(visible), prices),
    facets: rules.facets(facetRows, query.filters, query.facet),
    breakdown: rules
      .breakdown(visible, query.breakdown)
      .map((group) => redactTotals(group, prices)),
    complete: source.complete,
    ...(source.complete ? {} : { partialReason: source.partialReason }),
    nextOffset: query.offset + query.limit < groups.size ? query.offset + query.limit : null,
  };
}

/** Exact filtered selection for the existing client workbook, unlike the bounded page.
 * Partial sources cannot be exported as complete. Prices are redacted before any output. */
export function inventoryExportRows(
  scope: InventoryScope,
  source: InventorySource,
  query: InventoryPageQuery,
  rules: InventoryRules,
) {
  assertScope(scope);
  const prices = canView(scope.offers);
  assertQuery(query, prices);
  if (!source.complete) throw new InventoryProjectionError("invalid-source");
  return scopedRows(scope, source)
    .filter(rules.search(query.q))
    .filter(({ fact }) => rules.admits(fact, query.filters))
    .filter(({ fact }) => query.stock === "all" || stateOf(fact) === query.stock)
    .map((row) => redactRow(row, prices));
}
