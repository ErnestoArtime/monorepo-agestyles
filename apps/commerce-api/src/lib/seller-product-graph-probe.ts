/** AG331 provisional read-only adapter diagnostic. Graph contract still needs disposable CI proof. */
import { ProductPageError } from "./seller-product-page";
type Row = Record<string, unknown>;
export type ProductReadPort = (input: {
  entity: string;
  fields: string[];
  filters: Row;
  pagination: { skip: number; take: number; order: Record<string, "ASC"> };
}) => Promise<{ data: Row[]; metadata?: { count?: number; skip?: number } }>;
export const VENDOR_PRODUCT_FIELDS = [
  "id",
  "title",
  "status",
  "created_at",
  "thumbnail",
  "metadata",
  "categories.id",
  "categories.name",
  "variants.id",
  "variants.title",
  "variants.sku",
];
export const OWN_OFFER_FIELDS = [
  "id",
  "seller_id",
  "product_id",
  "variant_id",
  "sku",
  "prices.amount",
  "prices.currency_code",
  "prices.min_quantity",
  "inventory_item_link.inventory_item_id",
];
/** Explicit AG317/320 projection plus the seller SKU and inventory quantity for this probe.
 * Bare fields replace defaults; computed price needs the variant price-set relation.
 */
export const PRODUCT_PUBLIC_OFFER_FIELDS =
  "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock,sku,inventory_quantity";
export function computedProductOffer(offer: Row, currency: string) {
  const variant = offer.product_variant as { price_set?: { id?: unknown } } | undefined;
  const price = offer.calculated_price as
    { currency_code?: unknown; calculated_amount?: unknown } | undefined;
  return (
    typeof variant?.price_set?.id === "string" &&
    !!variant.price_set.id &&
    price?.currency_code === currency &&
    price.calculated_amount != null &&
    Number.isFinite(Number(price.calculated_amount)) &&
    Number(price.calculated_amount) >= 0 &&
    typeof offer.in_stock === "boolean" &&
    offer.inventory_quantity != null &&
    Number.isFinite(Number(offer.inventory_quantity)) &&
    Number(offer.inventory_quantity) >= 0
  );
}

/** Stable bounded pages. Failure cannot be interpreted as completeness or an empty list. */
export async function readProductGraphPages(
  port: ProductReadPort,
  entity: string,
  fields: string[],
  filters: Row,
  pageSize = 200,
  cap = 20000,
) {
  if (
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 200 ||
    !Number.isSafeInteger(cap) ||
    cap < pageSize
  )
    throw new ProductPageError("invalid-query");
  const data: Row[] = [],
    ids = new Set<unknown>();
  let expected: number | undefined;
  for (let skip = 0; skip < cap; skip += pageSize) {
    const take = Math.min(pageSize, cap - skip);
    const page = await port({
      entity,
      fields,
      filters,
      pagination: { skip, take, order: { id: "ASC" } },
    });
    const count = page.metadata?.count;
    if (
      count === undefined ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      page.metadata?.skip !== skip
    )
      return { data, complete: false as const, partialReason: "source-unavailable" as const };
    if (
      (expected !== undefined && expected !== count) ||
      page.data.length !== Math.min(take, Math.max(0, count - skip))
    )
      return { data, complete: false as const, partialReason: "inconsistent-source" as const };
    for (const row of page.data) {
      if (typeof row.id !== "string" || !row.id || ids.has(row.id))
        return { data, complete: false as const, partialReason: "inconsistent-source" as const };
      ids.add(row.id);
      data.push(row);
    }
    expected = count;
    if (data.length === count) return { data, complete: true as const, count };
  }
  return { data, complete: false as const, partialReason: "limit" as const };
}
export function productContract(data: Row[]) {
  return data
    .map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      // Graph and HTTP may return variants in different orders. Preserve identity and content.
      variants: (Array.isArray(r.variants) ? (r.variants as Row[]) : [])
        .map((v) => ({ id: v.id, title: v.title, sku: v.sku ?? null }))
        .sort((a, b) => String(a.id).localeCompare(String(b.id), "en")),
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id), "en"));
}
