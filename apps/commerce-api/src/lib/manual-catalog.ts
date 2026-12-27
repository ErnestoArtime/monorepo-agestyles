import type { queryGraph } from "./vendor-commissions";

type Query = ReturnType<typeof queryGraph>;
type Inventory = {
  location_levels?: { location_id: string; stocked_quantity: number; reserved_quantity: number }[];
};
type InventoryLink = {
  inventory_item_id: string;
  required_quantity?: number;
  inventory_item?: Inventory;
};
type SaleItem = {
  id: string;
  seller_id: string;
  product_id: string;
  variant_id: string;
  sku?: string | null;
  product?: { title: string; thumbnail?: string | null };
  product_variant?: { title: string };
  prices?: { amount: number; currency_code: string }[];
  inventory_item_link?: InventoryLink[] | InventoryLink | null;
};

const levelFields = ["location_id", "stocked_quantity", "reserved_quantity"];
const draftPrefix = "draft:";

/** AG-169 garments have Medusa inventory by variant, without a Mercur offer or price.
 * Re-resolve both ownership links on submission, never trust IDs from the picker. */
async function draftItems(
  query: Query,
  sellerId: string,
  variantIds?: string[],
): Promise<SaleItem[]> {
  const { data: actions } = await query.graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: { action: "PRODUCT_ADD", product_change: { created_by: sellerId } },
  });
  const owned = [...new Set(actions.map((row) => row.product_id).filter(Boolean))];
  if (!owned.length) return [];
  const { data } = await query.graph({
    entity: "product_variant",
    fields: [
      "id",
      "sku",
      "title",
      "product_id",
      "product.title",
      "product.thumbnail",
      "product.status",
      "inventory_items.inventory_item_id",
      "inventory_items.required_quantity",
      ...levelFields.map((field) => "inventory_items.inventory.location_levels." + field),
    ],
    filters: { product_id: owned, ...(variantIds ? { id: variantIds } : {}) },
  });
  const variants = data as {
    id: string;
    sku?: string;
    title: string;
    product_id: string;
    product?: { title: string; thumbnail?: string | null; status: string };
    inventory_items?: (InventoryLink & { inventory?: Inventory })[];
  }[];
  const { data: links } = await query.graph({
    entity: "inventory_item_seller",
    fields: ["inventory_item_id"],
    filters: { seller_id: sellerId },
  });
  const allowed = new Set(links.map((row) => row.inventory_item_id));
  return variants.flatMap((variant) => {
    const items = variant.inventory_items;
    if (
      variant.product?.status !== "draft" ||
      items?.length !== 1 ||
      !allowed.has(items[0].inventory_item_id)
    )
      return [];
    const { inventory, ...link } = items[0];
    return [
      {
        id: draftPrefix + variant.id,
        seller_id: sellerId,
        product_id: variant.product_id,
        variant_id: variant.id,
        sku: variant.sku,
        product: variant.product,
        product_variant: { title: variant.title },
        inventory_item_link: [{ ...link, inventory_item: inventory }],
      },
    ];
  });
}

export async function saleItems(query: Query, sellerId: string, ids?: string[]) {
  const drafts = ids
    ?.filter((id) => id.startsWith(draftPrefix))
    .map((id) => id.slice(draftPrefix.length));
  const offerIds = ids?.filter((id) => !id.startsWith(draftPrefix));
  const [{ data }, variants] = await Promise.all([
    offerIds?.length === 0
      ? { data: [] }
      : query.graph({
          entity: "offer",
          fields: [
            "id",
            "seller_id",
            "product_id",
            "variant_id",
            "sku",
            "inventory_item_link.inventory_item_id",
            "inventory_item_link.required_quantity",
            ...(!ids
              ? [
                  "product.title",
                  "product.thumbnail",
                  "product_variant.title",
                  "prices.amount",
                  "prices.currency_code",
                  ...levelFields.map(
                    (field) => "inventory_item_link.inventory_item.location_levels." + field,
                  ),
                ]
              : []),
          ],
          filters: { seller_id: sellerId, ...(offerIds ? { id: offerIds } : {}) },
        }),
    drafts?.length === 0 ? ([] as SaleItem[]) : draftItems(query, sellerId, drafts),
  ]);
  const offers = data as SaleItem[];
  const covered = new Set(offers.map((row) => row.variant_id));
  return [...offers, ...variants.filter((row) => !covered.has(row.variant_id))];
}

export async function manualCatalog(query: Query, sellerId: string) {
  const [rows, { data: locations }] = await Promise.all([
    saleItems(query, sellerId),
    query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const allowed = new Set(locations.map((row) => row.stock_location_id));
  return rows.flatMap((offer) => {
    const links = Array.isArray(offer.inventory_item_link)
      ? offer.inventory_item_link
      : [offer.inventory_item_link];
    if (links.length !== 1 || !links[0] || Number(links[0].required_quantity ?? 1) !== 1) return [];
    const levels = links[0].inventory_item?.location_levels ?? [];
    return [
      {
        id: offer.id,
        sku: offer.sku,
        title: offer.product?.title,
        thumbnail: offer.product?.thumbnail ?? null,
        variant: offer.product_variant?.title,
        price: offer.prices?.find((price) => price.currency_code === "usd")?.amount ?? null,
        available: Object.fromEntries(
          levels
            .filter((level) => allowed.has(level.location_id))
            .map((level) => [
              level.location_id,
              Math.max(0, Number(level.stocked_quantity) - Number(level.reserved_quantity ?? 0)),
            ]),
        ),
      },
    ];
  });
}
