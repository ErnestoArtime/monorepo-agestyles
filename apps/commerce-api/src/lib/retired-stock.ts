import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { withProductStockLocks } from "./catalog-restock";
import { productOrders } from "./product-orders";
import { openOrdersProblem, type RetiredItem } from "./retired-stock-rules";
import { saleTitle } from "./sale-title";

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};

/** The stock of some variants in every store that has them. */
async function retiredItems(scope: MedusaContainer, variantIds: string[]): Promise<RetiredItem[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: [
      "id",
      "title",
      "product.title",
      "inventory_items.inventory_item_id",
      "inventory_items.inventory.sku",
      "inventory_items.inventory.location_levels.location_id",
      "inventory_items.inventory.location_levels.stocked_quantity",
      "inventory_items.inventory.location_levels.reserved_quantity",
    ],
    filters: { id: variantIds },
  });
  const links = variants.flatMap((variant) =>
    ((variant.inventory_items ?? []) as Record<string, any>[])
      .filter((link) => link?.inventory)
      .map((link) => ({ variant, link })),
  );
  if (!links.length) return [];
  const itemIds = links.map(({ link }) => link.inventory_item_id);
  const locationIds = links.flatMap(({ link }) =>
    (link.inventory.location_levels ?? []).filter(Boolean).map((level: any) => level.location_id),
  );
  const [{ data: owners }, { data: locations }] = await Promise.all([
    query.graph({
      entity: "inventory_item_seller",
      fields: ["inventory_item_id", "seller_id"],
      filters: { inventory_item_id: itemIds },
    }),
    query.graph({
      entity: "stock_location",
      fields: ["id", "name"],
      filters: { id: locationIds },
    }),
  ]);
  const seller = new Map(owners.map((row) => [row.inventory_item_id, row.seller_id]));
  const place = new Map(locations.map((row) => [row.id, row.name ?? null]));
  return links.map(({ variant, link }) => ({
    variant_id: variant.id,
    inventory_item_id: link.inventory_item_id,
    seller_id: seller.get(link.inventory_item_id) ?? "",
    title: saleTitle(variant.product?.title ?? "Producto", variant.title),
    sku: link.inventory.sku ?? null,
    levels: (link.inventory.location_levels ?? []).filter(Boolean).map((level: any) => ({
      location_id: level.location_id,
      location_name: place.get(level.location_id) ?? null,
      stocked: Number(level.stocked_quantity ?? 0),
      reserved: Number(level.reserved_quantity ?? 0),
    })),
  }));
}

/**
 * Runs what retires some variants with their stock held still: with the same keys as a movement
 * or a sale of an agent, and only when no open order needs those units.
 */
export async function withRetiredStock<T>(
  scope: MedusaContainer,
  variantIds: string[],
  run: (items: RetiredItem[]) => Promise<T>,
): Promise<T> {
  const items = await retiredItems(scope, variantIds);
  const check = async () => {
    const now = await retiredItems(scope, variantIds);
    const parcels = (await productOrders(scope, variantIds)).filter((order) => order.on_its_way);
    const problem = openOrdersProblem(now, parcels);
    if (problem) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, problem);
    const { data: products } = await (
      scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph
    ).graph({
      entity: "product_variant",
      fields: ["product_id"],
      filters: { id: variantIds },
    });
    return withProductStockLocks(
      scope,
      products.map((row) => row.product_id),
      () => run(now),
    );
  };
  const keys = items.flatMap((item) =>
    item.levels.map(
      (level) => `agestyles-inventory:${item.inventory_item_id}:${level.location_id}`,
    ),
  );
  return keys.length
    ? scope.resolve(Modules.LOCKING).execute(keys, check, { timeout: 15 })
    : check();
}

/** Offers of any store for these variants: they leave with them. */
export async function offersOf(scope: MedusaContainer, filters: Record<string, unknown>) {
  const { data } = await (scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph).graph(
    { entity: "offer", fields: ["id", "seller_id"], filters },
  );
  return data.map((offer) => ({ id: String(offer.id), seller_id: String(offer.seller_id) }));
}

/** Who did it, as the history of movements shows it. */
export async function stockActor(scope: MedusaContainer, entity: "member" | "user", id: string) {
  const { data } = await (scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph).graph(
    { entity, fields: ["email"], filters: { id } },
  );
  return { id, email: entity === "user" ? "AgeStyles" : ((data[0]?.email as string) ?? null) };
}
