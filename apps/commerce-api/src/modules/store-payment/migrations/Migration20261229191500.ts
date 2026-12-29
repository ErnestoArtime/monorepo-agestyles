import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-257: how each store gets paid, one row per change. Additive: one new table. */
export class Migration20261229191500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_store_payment" ("id" text not null, "seller_id" text not null, "accepts_cash" boolean not null default false, "accounts" jsonb not null, "changed_by_type" text not null, "changed_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_store_payment_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_store_payment_deleted_at" ON "agestyles_store_payment" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_store_payment_seller" ON "agestyles_store_payment" ("seller_id", "created_at") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_store_payment" cascade;`);
  }
}
