import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261201130000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "agestyles_store_application" (
        "id" text primary key,
        "customer_id" text not null,
        "name" text not null,
        "description" text not null,
        "public_email" text not null,
        "seller_id" text null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null
      );
      create unique index if not exists "IDX_agestyles_store_application_customer"
        on "agestyles_store_application" ("customer_id") where "deleted_at" is null;
      create index if not exists "IDX_agestyles_store_application_deleted_at"
        on "agestyles_store_application" ("deleted_at") where "deleted_at" is null;
    `);
  }

  override async down(): Promise<void> {
    this.addSql('drop table if exists "agestyles_store_application";');
  }
}
