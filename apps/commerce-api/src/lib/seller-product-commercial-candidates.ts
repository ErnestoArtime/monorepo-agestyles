/** Select a superset of products whose commercial facts can affect one exact query.
 * Preserve full structural source for category/kind/global option fallback.
 * Never use selected IDs as authorization; the caller supplies independently verified compact data.
 */
import { parseProductPage } from "./seller-product-page";
import type { Compact } from "./seller-product-compact-probe";
export async function selectProductCommercialCandidates(
  data: readonly Compact[],
  query: Record<string, unknown>,
) {
  const parsed = parseProductPage(query);
  const rules = await import("@agestyles/domain/product-list");
  const structural = data.map((p) => ({
    id: p.id,
    title: p.title,
    status: p.status,
    created_at: p.created_at,
    metadata: p.archived ? { agestyles_archived_at: true } : undefined,
    categories: p.categories,
    variants: p.variants.map((v) => ({
      id: v.id,
      title: v.title,
      sku: v.masterSku || v.ownSku || undefined,
    })),
  }));
  const facts = {
    stock: new Map<string, number>(),
    prices: new Map<string, unknown>(),
    sales: new Map<string, unknown>(),
  };
  // Status counts are across statuses; option facets ignore option, stock facets ignore stock.
  // Removing both filters and status yields a safe superset for rows, sorts, share & filtered export.
  const selected = new Set(
    rules
      .searchProducts(
        rules.filterProducts(structural, { ...parsed.filters, option: null, stock: null }, facts),
        parsed.q,
      )
      .map((p) => p.id),
  );
  return { ids: [...selected].sort(), data: data.filter((p) => selected.has(p.id)) };
}
