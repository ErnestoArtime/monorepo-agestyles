import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-164: «avísame cuando vuelva». Additive: two new tables, nothing else is touched. */
export class Migration20261226120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_restock_watch" ("id" text not null, "product_id" text not null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_restock_watch_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_restock_watch_deleted_at" ON "agestyles_restock_watch" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_restock_watch_product" ON "agestyles_restock_watch" ("product_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `create table if not exists "agestyles_restock_request" ("id" text not null, "product_id" text not null, "variant_id" text not null, "customer_id" text not null, "notified_at" timestamptz null, "canceled_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_restock_request_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_restock_request_deleted_at" ON "agestyles_restock_request" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_restock_request_pending" ON "agestyles_restock_request" ("customer_id", "variant_id") WHERE deleted_at IS NULL AND notified_at IS NULL AND canceled_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_restock_request_product" ON "agestyles_restock_request" ("product_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_restock_request" cascade;`);
    this.addSql(`drop table if exists "agestyles_restock_watch" cascade;`);
  }
}
