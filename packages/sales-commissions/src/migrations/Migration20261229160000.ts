import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-252: who bought, who reversed a sale, and payments to an agent. Additive. */
export class Migration20261229160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "agestyles_agent_sale" add column if not exists "buyer_key" text null, add column if not exists "reversed_by" text null, add column if not exists "reversed_at" timestamptz null, add column if not exists "restocked" boolean not null default false;`,
    );
    this.addSql(
      `alter table if exists "agestyles_commission_withdrawal" add column if not exists "request_id" text null;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_commission_withdrawal_request" ON "agestyles_commission_withdrawal" ("seller_id", "request_id") WHERE deleted_at IS NULL AND request_id IS NOT NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_agestyles_commission_withdrawal_request";`);
    this.addSql(
      `alter table if exists "agestyles_commission_withdrawal" drop column if exists "request_id";`,
    );
    this.addSql(
      `alter table if exists "agestyles_agent_sale" drop column if exists "buyer_key", drop column if exists "reversed_by", drop column if exists "reversed_at", drop column if exists "restocked";`,
    );
  }
}
