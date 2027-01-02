import { MedusaService, InjectTransactionManager, MedusaContext } from "@medusajs/framework/utils";
import type { Context } from "@medusajs/framework/types";
import { procurementStore, type PurchaseAction } from "./procurement-store";
import InventoryMovement from "./models/inventory-movement";

export type InventoryMovementRecord = {
  id: string;
  seller_id: string;
  inventory_item_id: string;
  location_id: string;
  type: "alta" | "baja" | "venta" | "ajuste";
  delta: number;
  quantity_before: number;
  quantity_after: number;
  reason: string | null;
  actor_id: string;
  actor_email: string | null;
  title: string | null;
  sku: string | null;
  location_name: string | null;
  created_at: Date;
};

class InventoryMovementsService extends MedusaService({ InventoryMovement }) {
  @InjectTransactionManager()
  async catalogRestockDates(
    ids: string[],
    sellerId: string | null,
    @MedusaContext() context: Context = {},
  ) {
    const db = context.transactionManager as {
      execute<T>(sql: string, args: string[]): Promise<T[]>;
    };
    const result = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const batch = ids.slice(i, i + 200);
      const scope = sellerId ? "seller_id = ?" : "catalog_restock_global = true";
      const rows = await db.execute<{ product_id: string; at: Date | string }>(
        `select catalog_restock_product_id as product_id, max(created_at) as at
        from agestyles_inventory_movement where deleted_at is null and ${scope}
        and catalog_restock_product_id in (${batch.map(() => "?").join(",")})
        group by catalog_restock_product_id`,
        sellerId ? [sellerId, ...batch] : batch,
      );
      for (const row of rows) result.set(row.product_id, new Date(row.at).toISOString());
    }
    return result;
  }

  @InjectTransactionManager()
  async procurement(
    access: Parameters<typeof procurementStore>[1],
    actor: string,
    command?: PurchaseAction,
    @MedusaContext() context: Context = {},
  ) {
    return procurementStore(
      context.transactionManager as Parameters<typeof procurementStore>[0],
      access,
      actor,
      command,
    );
  }
}

export default InventoryMovementsService;
