import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-251: the store's own note about an order. Additive: one new table. */
export class Migration20261229025200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_order_note" ("id" text not null, "seller_id" text not null, "order_id" text not null, "note" text not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_order_note_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_order_note_deleted_at" ON "agestyles_order_note" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_order_note_order" ON "agestyles_order_note" ("order_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_order_note" cascade;`);
  }
}
