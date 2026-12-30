import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** WhatsApp, chosen address and rejection of an application (AG-253). Only adds columns. */
export class Migration20261230090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      alter table if exists "agestyles_store_application"
        add column if not exists "whatsapp" text null,
        add column if not exists "handle" text null,
        add column if not exists "rejected_at" timestamptz null,
        add column if not exists "rejection_reason" text null;
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`
      alter table if exists "agestyles_store_application"
        drop column if exists "whatsapp",
        drop column if exists "handle",
        drop column if exists "rejected_at",
        drop column if exists "rejection_reason";
    `);
  }
}
