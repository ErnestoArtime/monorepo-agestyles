import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  verifiedRestock,
  type Receipt,
  type Snapshot,
  type RestockCandidate,
} from "./catalog-restock-rules";
export type { RestockCandidate } from "./catalog-restock-rules";

type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};
const rows = (value: unknown): Row[] => [value ?? []].flat().filter(Boolean) as Row[];
const quantity = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  value !== "" &&
  Number.isFinite(Number(value)) &&
  Number(value) >= 0
    ? Number(value)
    : NaN;
const graphOf = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function linkedProduct(scope: MedusaContainer, item: string) {
  const graph = graphOf(scope);
  const { data: links } = await graph.graph({
    entity: "offer_inventory_item",
    fields: ["offer_id"],
    filters: { inventory_item_id: item },
  });
  if (!links.length) return null;
  const { data: offers } = await graph.graph({
    entity: "offer",
    fields: ["product_id"],
    filters: { id: links.map((link) => link.offer_id) },
  });
  const products = [...new Set(offers.map((offer) => offer.product_id).filter(Boolean))];
  return products.length === 1 ? String(products[0]) : null;
}

/** All current offers, including other variants and sellers. Missing/unmanaged stock is not zero. */
async function readSnapshot(scope: MedusaContainer, product: string): Promise<Snapshot | null> {
  const graph = graphOf(scope);
  const [{ data: products }, { data: offers }] = await Promise.all([
    graph.graph({ entity: "product", fields: ["id", "status"], filters: { id: product } }),
    graph.graph({
      entity: "offer",
      fields: [
        "id",
        "seller_id",
        "manage_inventory",
        "allow_backorder",
        "prices.amount",
        "inventory_item_link.inventory_item_id",
        "inventory_item_link.inventory_item.location_levels.location_id",
        "inventory_item_link.inventory_item.location_levels.stocked_quantity",
        "inventory_item_link.inventory_item.location_levels.reserved_quantity",
      ],
      filters: { product_id: product },
    }),
  ]);
  if (products[0]?.status !== "published" || !offers.length) return null;
  const sellers = [...new Set(offers.map((offer) => offer.seller_id).filter(Boolean))];
  if (!sellers.length) return null;
  const { data: owned } = await graph.graph({
    entity: "stock_location_seller",
    fields: ["seller_id", "stock_location_id"],
    filters: { seller_id: sellers },
  });
  const locations = new Set(owned.map((row) => `${row.seller_id}:${row.stock_location_id}`));
  return {
    product,
    offers: offers.map((offer) => {
      const links = rows(offer.inventory_item_link);
      return {
        id: String(offer.id),
        item: links.length === 1 ? String(links[0].inventory_item_id) : undefined,
        seller: String(offer.seller_id),
        priced: rows(offer.prices).some(
          (price) => Number.isFinite(quantity(price.amount)) && quantity(price.amount) > 0,
        ),
        // Bundles with several items need a different availability calculation; don't infer.
        managed:
          offer.manage_inventory === true && offer.allow_backorder === false && links.length === 1,
        levels: links.flatMap((link) =>
          rows(link.inventory_item?.location_levels)
            .filter((level) => locations.has(`${offer.seller_id}:${level.location_id}`))
            .map((level) => ({
              item: String(link.inventory_item_id),
              location: String(level.location_id),
              stock: quantity(level.stocked_quantity),
              reserved: quantity(level.reserved_quantity),
            })),
        ),
      };
    }),
  };
}

/** Prepare at the actual inbound path, serialized between ledger stock movements of any seller of this product. */
export async function withReceiptRestock<T>(
  scope: MedusaContainer,
  receipt: Receipt,
  run: (candidate?: RestockCandidate) => Promise<T>,
): Promise<T> {
  if (!receipt.inventory_item_id) return run();
  const potential =
    receipt.type === "alta" &&
    receipt.quantity_before === 0 &&
    receipt.quantity_after > 0 &&
    receipt.delta === receipt.quantity_after;
  let product: string | null = null;
  try {
    product = await linkedProduct(scope, receipt.inventory_item_id);
  } catch {
    // Missing evidence never blocks a physical receipt or fabricates a novelty.
  }
  if (!product) return run();
  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-restock-product:${product}`,
    async () => {
      if (!potential) return run();
      let before: Snapshot | null = null;
      try {
        before = await readSnapshot(scope, product!);
        // A first entry on a known, linked article has confirmed absence of a level, not an unknown count.
        if (before && receipt.first_entry) {
          for (const offer of before.offers) {
            if (
              offer.seller === receipt.seller_id &&
              offer.item === receipt.inventory_item_id &&
              !offer.levels.length
            )
              offer.levels = [
                {
                  item: receipt.inventory_item_id!,
                  location: receipt.location_id,
                  stock: 0,
                  reserved: 0,
                },
              ];
          }
        }
      } catch {
        // Optional novelty evidence; stock movement remains the durable transaction.
      }
      return run(before ? { before, receipt } : undefined);
    },
    { timeout: 15 },
  );
}

/** Stamp the ledger row only after the inventory update, compensated with the movement itself. */
export async function receiptRestockFields(scope: MedusaContainer, candidate?: RestockCandidate) {
  if (!candidate) return {};
  try {
    return verifiedRestock(candidate, await readSnapshot(scope, candidate.before.product)) ?? {};
  } catch {
    return {};
  }
}

/** Manual sale/reversal uses the same product locks after holding its existing item locks. */
export function withProductStockLocks<T>(
  scope: MedusaContainer,
  productIds: unknown[],
  run: () => Promise<T>,
): Promise<T> {
  const keys = [...new Set(productIds.filter((id): id is string => typeof id === "string" && !!id))]
    .sort()
    .map((id) => `agestyles-restock-product:${id}`);
  return keys.length ? scope.resolve(Modules.LOCKING).execute(keys, run, { timeout: 15 }) : run();
}

/** Older manual-sale receipts retain inventory identity, not necessarily the product id. */
export async function withInventoryStockLocks<T>(
  scope: MedusaContainer,
  itemIds: string[],
  run: () => Promise<T>,
): Promise<T> {
  const products = await Promise.all(
    [...new Set(itemIds)].map((item) => linkedProduct(scope, item).catch(() => null)),
  );
  return withProductStockLocks(scope, products, run);
}
