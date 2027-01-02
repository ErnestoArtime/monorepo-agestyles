import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { isProductVisibleToSeller } from "@mercurjs/core/api/vendor/products/helpers";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  applyMovement,
  parseMovementInput,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import {
  asInvalidData,
  queryGraph,
  readFilters,
  requireInventoryAccess,
  toServiceFilters,
  withCurrentSkus,
  type SellerRequest,
} from "../../../../lib/vendor-inventory-movements";
import { withReceiptRestock } from "../../../../lib/catalog-restock";
import { clearCatalogCache } from "../../../../lib/storefront-catalog";
import { recordFirstEntry } from "../../../../lib/first-stock";
import { parseFirstEntry } from "../../../../lib/first-stock-rules";
import { productOrders } from "../../../../lib/product-orders";
import { saleTitle } from "../../../../lib/sale-title";
import { recordInventoryMovementWorkflow } from "../../../../workflows/record-inventory-movement";

const MAX_PAGE = 100;

/** Seller-scoped movement history, newest first. */
export async function GET(req: SellerRequest, res: MedusaResponse) {
  const sellerId = requireInventoryAccess(req, "view");
  const filters = readFilters(req);
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), MAX_PAGE);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const service = req.scope.resolve<InventoryMovementsService>(
    AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  );
  const [movements, count] = await service.listAndCountInventoryMovements(
    toServiceFilters(sellerId, filters),
    { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset },
  );
  // Its online orders, which take units without a movement (AG-249).
  const orders =
    req.query.with_orders === "1" && filters.inventory_item_id
      ? await itemOrders(req, sellerId, filters.inventory_item_id)
      : undefined;
  res.json({
    inventory_movements: await withCurrentSkus(queryGraph(req), sellerId, movements),
    count,
    limit,
    offset,
    orders,
  });
}

/** The first units of a piece without a level in any warehouse (AG-259). */
async function firstEntry(req: SellerRequest, res: MedusaResponse, sellerId: string) {
  const memberId = req.auth_context?.actor_id;
  if (!memberId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "A member is required.");
  const body = req.body as Record<string, unknown>;
  const input = parseFirstEntry(body);
  if (input.variant_id) {
    const { data } = await queryGraph(req).graph({
      entity: "product_variant",
      fields: ["product_id"],
      filters: { id: input.variant_id },
    });
    const productId = data[0]?.product_id as string | undefined;
    if (!productId || !(await isProductVisibleToSeller(req.scope, sellerId, productId)))
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
    if (!["edit", "manage"].includes(req.permissions?.products ?? ""))
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite editar productos.");
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  const movement = await recordFirstEntry(req.scope, { sellerId, memberId }, input, reason || null);
  res.status(201).json({ inventory_movement: movement });
}

async function itemOrders(req: SellerRequest, sellerId: string, itemId: string) {
  const query = queryGraph(req);
  const [{ data: owned }, { data: links }] = await Promise.all([
    query.graph({
      entity: "inventory_item_seller",
      fields: ["inventory_item_id"],
      filters: { seller_id: sellerId, inventory_item_id: itemId },
    }),
    query.graph({
      entity: "inventory_item",
      fields: ["variants.id"],
      filters: { id: itemId },
    }),
  ]);
  if (!owned.length) return [];
  const variants = (links[0]?.variants ?? []) as { id?: string }[];
  const rows = await productOrders(
    req.scope,
    variants.flatMap((variant) => (variant?.id ? [variant.id] : [])),
    sellerId,
  );
  // Only what the history says: nothing about who bought.
  return rows
    .map(({ order_id, display_id, quantity, created_at, canceled_at }) => ({
      order_id,
      display_id,
      quantity,
      created_at,
      canceled_at,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 200);
}

/**
 * Registers an entry, exit, sale or quick adjustment and applies it to the
 * stock of one of the seller's inventory items at one of its locations.
 */
export async function POST(req: SellerRequest, res: MedusaResponse) {
  const sellerId = requireInventoryAccess(req, "edit");
  if ((req.body as { first_entry?: unknown } | undefined)?.first_entry === true)
    return firstEntry(req, res, sellerId);
  const input = asInvalidData(() => parseMovementInput(req.body));
  const query = queryGraph(req);
  const actorId = req.auth_context?.actor_id;
  if (!actorId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "A member is required.");

  const [
    { data: ownedItems },
    { data: ownedLocations },
    { data: items },
    { data: locations },
    { data: members },
  ] = await Promise.all([
    query.graph({
      entity: "inventory_item_seller",
      fields: ["inventory_item_id"],
      filters: { seller_id: sellerId, inventory_item_id: input.inventory_item_id },
    }),
    query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id: sellerId, stock_location_id: input.location_id },
    }),
    query.graph({
      entity: "inventory_item",
      fields: ["id", "title", "sku"],
      filters: { id: input.inventory_item_id },
    }),
    query.graph({
      entity: "stock_location",
      fields: ["id", "name"],
      filters: { id: input.location_id },
    }),
    query.graph({ entity: "member", fields: ["id", "email"], filters: { id: actorId } }),
  ]);
  if (!ownedItems.length || !items[0]) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The inventory item was not found for this seller.",
    );
  }
  if (!ownedLocations.length || !locations[0]) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The stock location was not found for this seller.",
    );
  }
  const item = items[0] as { title?: string | null; sku?: string | null };
  // The item's own title is only the variant's; the history has to say which product it was.
  const { data: offers } = item.sku
    ? await query.graph({
        entity: "offer",
        fields: ["product.title", "product_variant.title"],
        filters: { seller_id: sellerId, sku: item.sku },
      })
    : { data: [] };
  const offer = offers[0] as
    { product?: { title?: string }; product_variant?: { title?: string } } | undefined;
  const title = offer?.product?.title
    ? saleTitle(offer.product.title, offer.product_variant?.title)
    : (item.title ?? null);
  const location = locations[0] as { name?: string | null };
  const member = members[0] as { email?: string | null } | undefined;

  const inventory = req.scope.resolve(Modules.INVENTORY);
  const locking = req.scope.resolve(Modules.LOCKING);
  const movement = await locking.execute(
    `agestyles-inventory:${input.inventory_item_id}:${input.location_id}`,
    async () => {
      // The app repeats an attempt whose answer was lost: give it the movement already recorded.
      if (input.request_id) {
        const [recorded] = await req.scope
          .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
          .listInventoryMovements({ seller_id: sellerId, request_id: input.request_id });
        if (recorded) return recorded;
      }
      const [level] = await inventory.listInventoryLevels({
        inventory_item_id: input.inventory_item_id,
        location_id: input.location_id,
      });
      if (!level) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          "This inventory item has no stock level at that location.",
        );
      }
      const effect = asInvalidData(() =>
        applyMovement(input, {
          stocked: Number(level.stocked_quantity),
          reserved: Number(level.reserved_quantity),
        }),
      );
      const entry = {
        seller_id: sellerId,
        inventory_item_id: input.inventory_item_id,
        location_id: input.location_id,
        type: input.type,
        delta: effect.delta,
        quantity_before: effect.before,
        quantity_after: effect.after,
        reason: input.reason,
        actor_id: actorId,
        actor_email: member?.email ?? null,
        title,
        sku: item.sku ?? null,
        location_name: location.name ?? null,
        request_id: input.request_id,
      };
      return withReceiptRestock(req.scope, entry, async (restockCandidate) => {
        const { result } = await recordInventoryMovementWorkflow(req.scope).run({
          input: { ...entry, restockCandidate },
        });
        clearCatalogCache();
        return result;
      });
    },
    { timeout: 10 },
  );
  res.status(201).json({ inventory_movement: movement });
}
