import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261221172245 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "agestyles_admin_return_attempt" (
        "id" text not null,
        "order_id" text not null,
        "attempt_id" text not null,
        "item_id" text not null,
        "quantity" integer not null,
        "expected_remaining" integer not null,
        "reason" text not null,
        "location_id" text not null,
        "created_by" text not null,
        "receipt_id" text null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "agestyles_admin_return_attempt_pkey" primary key ("id")
      );
    `);
    this.addSql(
      'create unique index if not exists "IDX_age_return_attempt_key" on "agestyles_admin_return_attempt" ("order_id", "attempt_id");',
    );
    this.addSql(
      'create unique index if not exists "IDX_age_return_attempt_pending_line" on "agestyles_admin_return_attempt" ("order_id", "item_id") where receipt_id is null and deleted_at is null;',
    );
  }

  override async down(): Promise<void> {
    this.addSql(`
      do $$ begin
        if exists (select 1 from "agestyles_admin_return_attempt" limit 1) then
          raise exception 'Return attempts exist; preserve their idempotency records before rollback.';
        end if;
      end $$;
    `);
    this.addSql('drop table if exists "agestyles_admin_return_attempt";');
  }
}
