import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import {
  MovementValidationError,
  parseMovementFilters,
  type MovementFilters,
} from "@agestyles/inventory-movements";
import { currentSkus } from "./movement-skus";

export type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

export type QueryGraph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

/** Selected seller plus the inventory right the member holds in it. */
export function requireInventoryAccess(req: SellerRequest, mode: "view" | "edit"): string {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "A selected seller is required.");
  }
  const right = req.permissions?.inventory_items;
  const allowed =
    mode === "view"
      ? ["view", "edit", "manage"].includes(right ?? "")
      : ["edit", "manage"].includes(right ?? "");
  if (req.permissions_enforced !== true || !allowed) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Inventory movements are not allowed.");
  }
  return sellerId;
}

export function asInvalidData<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof MovementValidationError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    }
    throw error;
  }
}

export function readFilters(req: SellerRequest): MovementFilters {
  return asInvalidData(() => parseMovementFilters((req.query ?? {}) as Record<string, unknown>));
}

/** Service filters for a seller-scoped listing. */
export function toServiceFilters(sellerId: string, filters: MovementFilters) {
  const created: Record<string, Date> = {};
  if (filters.from) created.$gte = filters.from;
  if (filters.to) created.$lte = filters.to;
  return {
    seller_id: sellerId,
    ...(filters.inventory_item_id ? { inventory_item_id: filters.inventory_item_id } : {}),
    ...(filters.location_id ? { location_id: filters.location_id } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.actor_id ? { actor_id: filters.actor_id } : {}),
    ...(Object.keys(created).length ? { created_at: created } : {}),
  };
}

export function queryGraph(req: SellerRequest): QueryGraph {
  return req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as QueryGraph;
}

/** The movements with the SKU their pieces have now, the one the sheet and Inventario show. */
export async function withCurrentSkus<T extends { inventory_item_id: string; sku: string | null }>(
  query: QueryGraph,
  sellerId: string,
  movements: T[],
): Promise<T[]> {
  if (!movements.length) return movements;
  const [{ data: items }, { data: offers }] = await Promise.all([
    query.graph({
      entity: "inventory_item",
      fields: ["id", "sku", "variants.id", "variants.sku"],
      filters: { id: [...new Set(movements.map((row) => row.inventory_item_id))] },
    }),
    query.graph({
      entity: "offer",
      fields: ["sku", "product_variant.sku", "inventory_item_link.inventory_item_id"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const skus = currentSkus(items as Parameters<typeof currentSkus>[0], offers);
  return movements.map((row) => ({ ...row, sku: skus.get(row.inventory_item_id) ?? row.sku }));
}
