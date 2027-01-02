import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import { withReceiptRestock } from "./catalog-restock";
import { firstStockEntryWorkflow } from "../workflows/first-stock-entry";
import { entryLocation, type FirstEntryInput } from "./first-stock-rules";
import { saleTitle } from "./sale-title";
import { ensureStoreWarehouse } from "./store-warehouse";

type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};
type Actor = { sellerId: string; memberId: string };

const notFound = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, message);
};
const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};
const rows = (value: unknown): Row[] => [value ?? []].flat().filter(Boolean) as Row[];

/** The piece and what has to be made or joined for it to hold units of this store. */
async function readPiece(query: Graph, sellerId: string, input: FirstEntryInput) {
  if (input.inventory_item_id) {
    const [{ data: owners }, { data: items }] = await Promise.all([
      query.graph({
        entity: "inventory_item_seller",
        fields: ["seller_id"],
        filters: { inventory_item_id: input.inventory_item_id, seller_id: sellerId },
      }),
      query.graph({
        entity: "inventory_item",
        fields: ["id", "sku", "title", "variants.title", "variants.product.title"],
        filters: { id: input.inventory_item_id },
      }),
    ]);
    const item = items[0];
    if (!owners.length || !item) return notFound("No se encontró ese artículo en tu tienda.");
    const variant = rows(item.variants).find((row) => row.product?.title);
    return {
      itemId: item.id as string,
      sku: (item.sku as string | null) ?? null,
      title: variant ? saleTitle(variant.product.title, variant.title) : (item.title ?? null),
      productId: null,
      variantId: null,
      offerId: null,
      adopt: false,
    };
  }
  const [{ data: variants }, { data: offers }] = await Promise.all([
    query.graph({
      entity: "product_variant",
      fields: [
        "id",
        "title",
        "sku",
        "product_id",
        "product.title",
        "inventory_items.inventory_item_id",
      ],
      filters: { id: input.variant_id },
    }),
    query.graph({
      entity: "offer",
      fields: ["id", "sku", "inventory_item_link.inventory_item_id"],
      filters: { variant_id: input.variant_id, seller_id: sellerId },
    }),
  ]);
  const variant = variants[0];
  if (!variant) return notFound("La variante ya no existe. Actualiza la ficha.");
  const linked = rows(variant.inventory_items).map((row) => row.inventory_item_id as string);
  const offered = rows(offers[0]?.inventory_item_link).map(
    (row) => row.inventory_item_id as string,
  );
  const { data: owners } = linked.length
    ? await query.graph({
        entity: "inventory_item_seller",
        fields: ["inventory_item_id", "seller_id"],
        filters: { inventory_item_id: linked },
      })
    : { data: [] };
  const own = linked.filter((id) =>
    owners.some((row) => row.inventory_item_id === id && row.seller_id === sellerId),
  );
  // An item Medusa made for the variant, which no store ever had.
  const orphan = linked.filter((id) => !owners.some((row) => row.inventory_item_id === id));
  const candidates = offered.length ? offered : own.length ? own : orphan;
  if (candidates.length > 1)
    refuse("Esta variante usa varios artículos de inventario. Registra la entrada en Inventario.");
  const itemId = candidates[0] ?? null;
  return {
    itemId,
    sku: (variant.sku || offers[0]?.sku || null) as string | null,
    title: saleTitle(variant.product?.title ?? "Producto", variant.title),
    productId: variant.product_id as string,
    variantId: itemId && linked.includes(itemId) ? null : (variant.id as string),
    offerId: offers[0] && !offered.length ? (offers[0].id as string) : null,
    adopt: !!itemId && !offered.length && !own.length,
  };
}

/**
 * «Registrar primera entrada» (AG-259): units somebody counted for a piece that has no level in
 * any warehouse of the store. Repeating the attempt gives the same movement; another attempt over
 * a piece that already has a level is refused, so a lost answer never counts twice.
 */
export async function recordFirstEntry(
  scope: MedusaContainer,
  actor: Actor,
  input: FirstEntryInput,
  reason: string | null,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const locking = scope.resolve(Modules.LOCKING);
  const movements = scope.resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE);
  // Who is allowed to is known before a warehouse is made.
  const piece = await readPiece(query, actor.sellerId, input);
  const owned = async () =>
    (
      await query.graph({
        entity: "stock_location_seller",
        fields: ["stock_location_id"],
        filters: { seller_id: actor.sellerId },
      })
    ).data.map((row) => String(row.stock_location_id));

  const locationId =
    entryLocation(await owned(), input.location_id) ??
    (await ensureStoreWarehouse(scope, actor.sellerId)).id;

  return locking.execute(
    [
      `agestyles-first-entry:${actor.sellerId}:${input.variant_id ?? piece.itemId}`,
      // Putting a price also makes the item of a variant: only one of the two does.
      ...(piece.productId ? [`agestyles-sale:${actor.sellerId}:${piece.productId}`] : []),
      ...(piece.itemId ? [`agestyles-inventory:${piece.itemId}:${locationId}`] : []),
    ],
    async () => {
      const [recorded] = await movements.listInventoryMovements({
        seller_id: actor.sellerId,
        request_id: input.request_id,
      });
      if (recorded) return recorded;
      const now = await readPiece(query, actor.sellerId, input);
      if (now.itemId) {
        const levels = await scope
          .resolve(Modules.INVENTORY)
          .listInventoryLevels({ inventory_item_id: now.itemId, location_id: await owned() });
        if (levels.length)
          refuse("Esta pieza ya tiene existencias registradas. Actualiza para ver cuántas.");
      }
      const wanted = now.sku?.trim() || `AS-${(now.variantId ?? "").slice(-8).toUpperCase()}`;
      const { data: same } = now.itemId
        ? { data: [] }
        : await query.graph({
            entity: "inventory_item",
            fields: ["id"],
            filters: { sku: wanted },
          });
      const sku = now.itemId
        ? now.sku
        : same.length
          ? `${wanted}-${now.variantId!.slice(-5)}`
          : wanted;
      const [{ data: members }, { data: locations }] = await Promise.all([
        query.graph({ entity: "member", fields: ["email"], filters: { id: actor.memberId } }),
        query.graph({ entity: "stock_location", fields: ["name"], filters: { id: locationId } }),
      ]);
      const entry = {
        inventory_item_id: now.itemId,
        item: { sku: sku ?? wanted, title: now.title ?? "Artículo" },
        link_variant_id: now.variantId,
        link_offer_id: now.offerId,
        link_seller: now.adopt,
        movement: {
          seller_id: actor.sellerId,
          location_id: locationId,
          type: "alta" as const,
          delta: input.quantity,
          quantity_before: 0,
          quantity_after: input.quantity,
          reason: reason ?? "Primera entrada",
          actor_id: actor.memberId,
          actor_email: members[0]?.email ?? null,
          title: now.title,
          sku,
          location_name: locations[0]?.name ?? null,
          request_id: input.request_id,
        },
      };
      return withReceiptRestock(
        scope,
        { ...entry.movement, inventory_item_id: now.itemId, first_entry: true },
        async (restockCandidate) => {
          const { result } = await firstStockEntryWorkflow(scope).run({
            input: { ...entry, movement: { ...entry.movement, restockCandidate } },
          });
          return result;
        },
      );
    },
    { timeout: 15 },
  );
}
