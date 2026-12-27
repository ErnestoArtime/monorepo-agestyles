import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-195: the attempt that recorded each row. Additive; existing rows keep it empty. */
export class Migration20261227150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "agestyles_agent_sale" add column if not exists "request_id" text null;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_agent_sale_request" ON "agestyles_agent_sale" ("seller_id", "request_id") WHERE deleted_at IS NULL AND request_id IS NOT NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_agestyles_agent_sale_request";`);
    this.addSql(`alter table if exists "agestyles_agent_sale" drop column if exists "request_id";`);
  }
}
