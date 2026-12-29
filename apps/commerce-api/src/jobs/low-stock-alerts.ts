import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { notifySellerMembers, queryGraph } from "../lib/notifications";
import { saleTitle } from "../lib/sale-title";
import { readStockAlerts } from "../lib/stock-alert";
import { stockAlert } from "../lib/stock-alert-rules";

const PAGE = 200;
/** Remembers in the inventory item what the store already knows about it. */
const MARK = "agestyles_stock_alert";

type Level = { stocked_quantity?: number | null; reserved_quantity?: number | null };
type Item = {
  id: string;
  sku?: string | null;
  title?: string | null;
  metadata?: Record<string, unknown> | null;
  location_levels?: Level[];
  variants?: { title?: string | null; product?: { title?: string | null } | null }[];
};

const available = (item: Item) =>
  (item.location_levels ?? []).reduce(
    (sum, level) =>
      sum + Number(level.stocked_quantity ?? 0) - Number(level.reserved_quantity ?? 0),
    0,
  );

async function loadItems(container: MedusaContainer, ids: string[]): Promise<Item[]> {
  const query = queryGraph(container);
  const base = [
    "id",
    "sku",
    "title",
    "metadata",
    "location_levels.stocked_quantity",
    "location_levels.reserved_quantity",
  ];
  try {
    const { data } = await query.graph({
      entity: "inventory_item",
      fields: [...base, "variants.title", "variants.product.title"],
      filters: { id: ids },
    });
    return data as unknown as Item[];
  } catch {
    const { data } = await query.graph({
      entity: "inventory_item",
      fields: base,
      filters: { id: ids },
    });
    return data as unknown as Item[];
  }
}

/**
 * Product name for each inventory item. Mercur keeps one inventory item per offer, linked
 * through `inventory_item_link`; the item's own title is the variant's («Default»).
 */
async function productTitles(
  container: MedusaContainer,
  sellerIds: string[],
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  if (!sellerIds.length) return titles;
  const { data } = await queryGraph(container).graph({
    entity: "offer",
    fields: ["product.title", "product_variant.title", "inventory_item_link.inventory_item_id"],
    filters: { seller_id: sellerIds },
  });
  for (const offer of data as {
    product?: { title?: string | null } | null;
    product_variant?: { title?: string | null } | null;
    inventory_item_link?: { inventory_item_id?: string | null }[] | null;
  }[]) {
    if (!offer.product?.title) continue;
    const title = saleTitle(offer.product.title, offer.product_variant?.title);
    for (const link of offer.inventory_item_link ?? [])
      if (link.inventory_item_id) titles.set(link.inventory_item_id, title);
  }
  return titles;
}

function label(item: Item, titles: Map<string, string>): string | undefined {
  const variant = item.variants?.find((entry) => entry.product?.title);
  const product =
    titles.get(item.id) ??
    (variant?.product?.title ? saleTitle(variant.product.title, variant.title) : undefined);
  return (
    product ??
    (item.title && item.title !== "Default" ? item.title : undefined) ??
    item.sku ??
    undefined
  );
}

/**
 * Tells the owner, administration and inventory roles of a store when one of its items runs out,
 * or gets down to the units that store chose (AG-238). Once each time it happens: it used to
 * repeat every week for everything under 3, nearly the whole catalog of a store of single pieces.
 */
export default async function lowStockAlerts(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  if (process.env.AGESTYLES_STOCK_ALERTS === "off") return;
  try {
    await container.resolve(Modules.LOCKING).execute(
      "agestyles-notifications:low-stock",
      async () => {
        const query = queryGraph(container);
        const inventory = container.resolve(Modules.INVENTORY);
        let alerts = 0;
        for (let skip = 0; ; skip += PAGE) {
          const { data: links } = await query.graph({
            entity: "inventory_item_seller",
            fields: ["inventory_item_id", "seller_id"],
            pagination: { take: PAGE, skip },
          });
          if (links.length === 0) break;
          const sellerByItem = new Map(
            (links as { inventory_item_id: string; seller_id: string }[]).map((link) => [
              link.inventory_item_id,
              link.seller_id,
            ]),
          );
          const sellerIds = [...new Set(sellerByItem.values())];
          const [titles, thresholds] = await Promise.all([
            productTitles(container, sellerIds),
            readStockAlerts(container, sellerIds),
          ]);
          for (const item of await loadItems(container, [...sellerByItem.keys()])) {
            const sellerId = sellerByItem.get(item.id);
            // A size that never had stock has not run out of it.
            if (!sellerId || !item.location_levels?.length) continue;
            const units = Math.max(available(item), 0);
            const before = item.metadata?.[MARK];
            const { mark, tell } = stockAlert(
              units,
              thresholds.get(sellerId) ?? 0,
              typeof before === "string" ? before : null,
            );
            if (mark === before) continue;
            if (tell) {
              await notifySellerMembers(container, {
                event_code: "seller_low_stock",
                seller_id: sellerId,
                params: { product: label(item, titles), available: units },
                key: ["low_stock", item.id, String(Date.now())],
              });
              alerts += 1;
            }
            await inventory.updateInventoryItems({
              id: item.id,
              metadata: { ...(item.metadata ?? {}), [MARK]: mark },
            });
          }
          if (links.length < PAGE) break;
        }
        if (alerts > 0) logger.info(`Low stock check: ${alerts} items told to their stores`);
      },
      { timeout: 1 },
    );
  } catch (error) {
    logger.warn(
      `Low stock check skipped: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export const config = { name: "agestyles-low-stock-alerts", schedule: "*/30 * * * *" };
