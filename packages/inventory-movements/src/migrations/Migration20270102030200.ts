import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-307: only new, verified receipts can be marked as catalogue novelties. No backfill. */
export class Migration20270102030200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "agestyles_inventory_movement" add column "catalog_restock_product_id" text null, add column "catalog_restock_global" boolean not null default false;`,
    );
    this.addSql(
      `create index "IDX_agestyles_inventory_movement_restock" on "agestyles_inventory_movement" ("catalog_restock_product_id", "seller_id", "created_at") where deleted_at is null and catalog_restock_product_id is not null;`,
    );
  }
  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_agestyles_inventory_movement_restock";`);
    this.addSql(
      `alter table "agestyles_inventory_movement" drop column "catalog_restock_product_id", drop column "catalog_restock_global";`,
    );
  }
}
