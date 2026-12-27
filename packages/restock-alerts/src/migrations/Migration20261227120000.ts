import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-184: each store chooses its own products. Additive: the choices already made are kept. */
export class Migration20261227120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "agestyles_restock_watch" add column if not exists "seller_id" text null;`,
    );
    this.addSql(`drop index if exists "IDX_agestyles_restock_watch_product";`);
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_restock_watch_product_seller" ON "agestyles_restock_watch" ("product_id", "seller_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_agestyles_restock_watch_product_seller";`);
    // One choice per product, as before: the oldest stays.
    this.addSql(
      `delete from "agestyles_restock_watch" a using "agestyles_restock_watch" b where a.product_id = b.product_id and a.deleted_at is null and b.deleted_at is null and (a.created_at, a.id) > (b.created_at, b.id);`,
    );
    this.addSql(
      `alter table if exists "agestyles_restock_watch" drop column if exists "seller_id";`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_restock_watch_product" ON "agestyles_restock_watch" ("product_id") WHERE deleted_at IS NULL;`,
    );
  }
}
