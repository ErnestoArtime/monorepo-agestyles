import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-227: notes about buyers and people added by hand. Additive: one new table. */
export class Migration20261228122700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_store_customer" ("id" text not null, "seller_id" text not null, "buyer_key" text not null, "name" text null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_store_customer_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_store_customer_deleted_at" ON "agestyles_store_customer" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_store_customer_buyer" ON "agestyles_store_customer" ("seller_id", "buyer_key") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_store_customer" cascade;`);
  }
}
