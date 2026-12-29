import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-249: what each variant cost its store. Additive: one new table. */
export class Migration20261229140249 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_product_cost" ("id" text not null, "seller_id" text not null, "variant_id" text not null, "cents" integer not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_product_cost_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_product_cost_deleted_at" ON "agestyles_product_cost" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_product_cost_variant" ON "agestyles_product_cost" ("seller_id", "variant_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_product_cost" cascade;`);
  }
}
