/** Inert read-only contract. An HTTP/Graph adapter must establish the scope independently.
 * No database, cache, write path or route registration here.
 */
import type {
  ProductFilters,
  ProductSort,
  StockFilter,
} from "@agestyles/domain/product-list" with {
  "resolution-mode": "import",
};

export const PRODUCT_PAGE_LIMIT = 40;
const MAX_SOURCE = 20_000;
const statuses = ["all", "published", "proposed", "draft", "rejected", "archived"] as const;
const sorts: ProductSort[] = ["new", "name", "price", "stock"];
const stockFilters: StockFilter[] = ["out", "low", "unpriced", "sale"];
type Status = (typeof statuses)[number];
type Right = "view" | "edit" | "manage" | "none";
type Price = { amount: number; currency_code: string; from: boolean };
export type ProductPageQuery = {
  q: string;
  status: Status;
  sort: ProductSort;
  filters: ProductFilters;
  offset: number;
  limit: number;
};
export class ProductPageError extends Error {
  readonly code: "unauthorized" | "forbidden" | "invalid-query" | "invalid-source";
  constructor(code: ProductPageError["code"]) {
    super(code);
    this.code = code;
    this.name = "ProductPageError";
  }
}
const canView = (right: Right) => ["view", "edit", "manage"].includes(right);
const invalid = (): never => {
  throw new ProductPageError("invalid-query");
};
function parseString(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    return invalid();
  return value.trim();
}
function boundedInteger(value: unknown, min: number, max: number) {
  const text = parseString(value, 6);
  const n = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max) return invalid();
  return n;
}
export function parseProductPage(query: Record<string, unknown>): ProductPageQuery {
  if (
    Object.keys(query).some(
      (k) =>
        !["q", "status", "sort", "category", "kind", "option", "stock", "offset", "limit"].includes(
          k,
        ),
    )
  )
    return invalid();
  const status = parseString(query.status ?? "all", 16) as Status;
  const sort = parseString(query.sort ?? "new", 12) as ProductSort;
  const stock = (parseString(query.stock ?? "", 12) || null) as StockFilter | null;
  if (
    !statuses.includes(status) ||
    !sorts.includes(sort) ||
    (stock && !stockFilters.includes(stock))
  )
    return invalid();
  return {
    q: parseString(query.q ?? "", 120),
    status,
    sort,
    filters: {
      category: parseString(query.category ?? "", 160) || null,
      kind: parseString(query.kind ?? "", 160) || null,
      option: parseString(query.option ?? "", 160) || null,
      stock,
    },
    offset: boundedInteger(query.offset ?? "0", 0, MAX_SOURCE),
    limit: boundedInteger(query.limit ?? String(PRODUCT_PAGE_LIMIT), 1, PRODUCT_PAGE_LIMIT),
  };
}

/** Verified IDs derive from Mercur's own draft/public visibility contract; the caller may not
 * build this set from query params or merely from matching product titles/SKUs.
 */
export type ProductPageScope = {
  sellerId: string;
  memberId: string;
  permissionsEnforced: boolean;
  products: Right;
  offers: Right;
  inventory: Right;
  visibleProductIds: ReadonlySet<string>;
  masterSkuVerifiedIds: ReadonlySet<string>;
};
type Product = {
  id: string;
  title: string;
  status?: string;
  created_at?: string;
  thumbnail?: string | null;
  metadata?: Record<string, unknown> | null;
  categories?: { id: string; name: string }[] | null;
  variants?: { id: string; title?: string; sku?: string | null }[];
};
/** The future reader must verify offer+variant+product+seller and item/warehouse identity before
 * forming these facts. Public prices are the regional computed price, never a private draft price.
 */
export type ProductVariantFact = {
  sellerId: string;
  productId: string;
  variantId: string;
  sku?: string | null;
  available: number | null;
  publicPrice?: Price | null;
};
export type ProductCommercialFact = {
  sellerId: string;
  productId: string;
  price: Price | null;
  sale?: { starts_at?: string; ends_at?: string } | null;
};
export type ProductPageSource = {
  products: Product[];
  variants: ProductVariantFact[];
  commercial: ProductCommercialFact[];
  /** Incomplete query/permission reads must never be interpreted as empty or zero. */
  complete: boolean;
  partialReason?: "limit" | "source-unavailable" | "inconsistent-source";
};
const badSource = (): never => {
  throw new ProductPageError("invalid-source");
};
const validPrice = (p: Price) =>
  p &&
  Number.isFinite(p.amount) &&
  p.amount >= 0 &&
  /^[a-z]{3}$/.test(p.currency_code) &&
  typeof p.from === "boolean";

function checkScope(scope: ProductPageScope, q: ProductPageQuery) {
  if (!scope.sellerId || !scope.memberId) throw new ProductPageError("unauthorized");
  if (!scope.permissionsEnforced || !canView(scope.products))
    throw new ProductPageError("forbidden");
  if (
    (!canView(scope.offers) &&
      (q.sort === "price" || q.filters.stock === "unpriced" || q.filters.stock === "sale")) ||
    (!canView(scope.inventory) &&
      (q.sort === "stock" || q.filters.stock === "out" || q.filters.stock === "low"))
  )
    throw new ProductPageError("forbidden");
}
/** Deterministic ID tie-break on equal legacy keys; no claim of cross-request snapshot. */
const byId = (a: Product, b: Product) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export async function prepareProductPageSource(scope: ProductPageScope, source: ProductPageSource) {
  checkScope(scope, parseProductPage({}));
  const rules = await import("@agestyles/domain/product-list");
  const canPrices = canView(scope.offers);
  const canStock = canView(scope.inventory);
  if (
    source.products.length > MAX_SOURCE ||
    source.variants.length > MAX_SOURCE * 6 ||
    source.commercial.length > MAX_SOURCE ||
    source.complete === Boolean(source.partialReason) ||
    (source.partialReason !== undefined &&
      !["limit", "source-unavailable", "inconsistent-source"].includes(source.partialReason))
  )
    return badSource();
  const products = new Map<string, Product>();
  const variantOwners = new Map<string, string>();
  for (const p of source.products) {
    if (!scope.visibleProductIds.has(p.id)) continue;
    if (!p.id || products.has(p.id)) return badSource();
    const variants = (p.variants ?? []).map((v) => {
      if (!v.id || variantOwners.has(v.id)) return badSource();
      variantOwners.set(v.id, p.id);
      return {
        id: v.id,
        title: v.title,
        sku: scope.masterSkuVerifiedIds.has(p.id) ? v.sku : undefined,
      };
    });
    // Never return arbitrary metadata, internal relations, costs, or cross-seller offers.
    products.set(p.id, {
      id: p.id,
      title: p.title,
      status: p.status,
      created_at: p.created_at,
      thumbnail: p.thumbnail,
      metadata: p.metadata?.agestyles_archived_at ? { agestyles_archived_at: true } : undefined,
      categories: (p.categories ?? []).map(({ id, name }) => ({ id, name })),
      variants,
    });
  }
  if (source.complete && products.size !== scope.visibleProductIds.size) return badSource();
  const ownerFacts = new Map<string, ProductVariantFact>();
  for (const v of source.variants) {
    if (v.sellerId !== scope.sellerId || variantOwners.get(v.variantId) !== v.productId) continue;
    if (
      ownerFacts.has(v.variantId) ||
      (v.available !== null && (!Number.isSafeInteger(v.available) || v.available < 0)) ||
      (v.publicPrice && (!validPrice(v.publicPrice) || v.publicPrice.currency_code !== "usd"))
    )
      return badSource();
    ownerFacts.set(v.variantId, v);
  }
  const commercial = new Map<string, ProductCommercialFact>();
  for (const f of source.commercial) {
    if (f.sellerId !== scope.sellerId || !products.has(f.productId)) continue;
    if (commercial.has(f.productId) || (f.price !== null && !validPrice(f.price)))
      return badSource();
    commercial.set(f.productId, f);
  }
  const stock = new Map<string, number>();
  const prices = new Map<string, Price>();
  const sales = new Map<string, NonNullable<ProductCommercialFact["sale"]>>();
  const variantStock = new Map<string, number>();
  const publicPrices = new Map<string, Price>();
  const items = [...products.values()]
    .map((p) => {
      let total = 0,
        unknown = !p.variants?.length;
      const variants = (p.variants ?? []).map((v) => {
        const fact = ownerFacts.get(v.id);
        if (canStock && fact?.available != null) {
          variantStock.set(v.id, fact.available);
          total += fact.available;
          if (!Number.isSafeInteger(total)) return badSource();
        } else unknown = true;
        if (
          canPrices &&
          canStock &&
          fact?.publicPrice &&
          fact.available != null &&
          fact.available > 0
        )
          publicPrices.set(v.id, fact.publicPrice);
        return { ...v, sku: v.sku || fact?.sku || undefined };
      });
      // A missing sibling is not zero. Known variant units remain visible individually.
      if (canStock && !unknown) stock.set(p.id, total);
      const f = commercial.get(p.id);
      if (canPrices && f?.price) prices.set(p.id, f.price);
      if (canPrices && f?.sale)
        sales.set(p.id, { starts_at: f.sale.starts_at, ends_at: f.sale.ends_at });
      return { ...p, variants };
    })
    .sort(byId);
  const facts = { stock, prices, sales };
  const run = (input: Record<string, unknown>, exportIds?: ReadonlySet<string> | "all") => {
    const q = parseProductPage(input);
    checkScope(scope, q);
    if (exportIds !== undefined && (!canPrices || !canStock))
      throw new ProductPageError("forbidden");
    if (exportIds !== undefined && !source.complete) return badSource();
    const inStatus = (item: Product) =>
      (q.status === "archived") === rules.isArchived(item) &&
      (q.status === "all" || q.status === "archived" || item.status?.toLowerCase() === q.status);
    // Partial inputs cannot assert an unpriced total (absence could mean a missing upstream page).
    if (!source.complete && q.filters.stock === "unpriced")
      return {
        complete: false as const,
        partialReason: source.partialReason,
        count: null,
        observedCount: 0,
        nextOffset: null,
        rows: [],
        facets: null,
        statusCounts: null,
        shareableCount: null,
        capabilities: { prices: canPrices, stock: canStock },
      };
    const matches = rules.sortProducts(
      rules.searchProducts(rules.filterProducts(items, q.filters, facts), q.q),
      q.sort,
      facts,
    );
    const visible = matches.filter(inStatus);
    const option = rules.shareOption(visible, q.filters.option, q.q);
    const eligible =
      canPrices && canStock
        ? visible.filter((p) => rules.sharePrice(p, publicPrices, option?.label))
        : [];
    const statusCounts = Object.fromEntries(
      statuses.map((s) => [
        s,
        matches.filter((p) =>
          s === "archived"
            ? rules.isArchived(p)
            : !rules.isArchived(p) && (s === "all" || p.status?.toLowerCase() === s),
        ).length,
      ]),
    );
    const listed = items.filter((p) => rules.isArchived(p) === (q.status === "archived"));
    const found = rules.categoryChoices(listed);
    const inCategory = rules.filterProducts(
      listed,
      { ...rules.NO_FILTERS, category: q.filters.category },
      facts,
    );
    const sheet = rules.sheetChoices(items, q.filters, q.q, facts, inStatus);
    const filteredStock = sheet.stock.filter(({ value }) =>
      value === "out" || value === "low" ? canStock : canPrices,
    );
    const page =
      exportIds === undefined
        ? visible.slice(q.offset, q.offset + q.limit)
        : exportIds === "all"
          ? visible
          : visible.filter((p) => exportIds.has(p.id));
    if (exportIds !== undefined && exportIds !== "all" && page.length !== exportIds.size)
      throw new ProductPageError("invalid-query");
    const rows = page.map((p) => ({
      product: p,
      ...(canStock
        ? {
            available: stock.get(p.id) ?? null,
            variantStock: (p.variants ?? []).map((v) => ({
              variantId: v.id,
              available: variantStock.get(v.id) ?? null,
            })),
          }
        : {}),
      ...(canPrices ? { price: prices.get(p.id) ?? null, sale: sales.get(p.id) ?? null } : {}),
      ...(canPrices && canStock
        ? { sharePrice: rules.sharePrice(p, publicPrices, option?.label) ?? null }
        : {}),
    }));
    return {
      complete: source.complete,
      partialReason: source.partialReason,
      count: source.complete ? visible.length : null,
      observedCount: visible.length,
      nextOffset:
        exportIds === undefined && source.complete && q.offset + page.length < visible.length
          ? q.offset + page.length
          : null,
      rows,
      facets: source.complete
        ? {
            categories: found.length > 1 ? found : [],
            kinds: found.length > 1 && !q.filters.category ? [] : rules.kindChoices(inCategory),
            options: sheet.options,
            stock: filteredStock,
          }
        : null,
      statusCounts: source.complete ? statusCounts : null,
      shareableCount: source.complete && canPrices && canStock ? eligible.length : null,
      capabilities: { prices: canPrices, stock: canStock },
    };
  };
  return {
    page: (input: Record<string, unknown>) => run(input),
    export: (input: Record<string, unknown>, selectedIds?: readonly string[]) =>
      run(input, exportSelection(input, selectedIds)),
  };
}

function exportSelection(
  input: Record<string, unknown>,
  selectedIds?: readonly string[],
): ReadonlySet<string> | "all" {
  if (input.offset !== undefined || input.limit !== undefined)
    throw new ProductPageError("invalid-query");
  if (
    selectedIds !== undefined &&
    (selectedIds.length > MAX_SOURCE ||
      selectedIds.some((id) => typeof id !== "string" || !id) ||
      new Set(selectedIds).size !== selectedIds.length)
  )
    throw new ProductPageError("invalid-query");
  return selectedIds === undefined ? "all" : new Set(selectedIds);
}
/** Existing public page contract remains capped at 40; shared export is explicit and guarded. */
export async function projectProductPage(
  scope: ProductPageScope,
  input: Record<string, unknown>,
  source: ProductPageSource,
) {
  checkScope(scope, parseProductPage(input));
  return (await prepareProductPageSource(scope, source)).page(input);
}
/** Exact complete filtered set or explicit selected IDs; no role-mask bypass. */
export async function projectProductExport(
  scope: ProductPageScope,
  input: Record<string, unknown>,
  source: ProductPageSource,
  selectedIds?: readonly string[],
) {
  exportSelection(input, selectedIds);
  checkScope(scope, parseProductPage(input));
  return (await prepareProductPageSource(scope, source)).export(input, selectedIds);
}
