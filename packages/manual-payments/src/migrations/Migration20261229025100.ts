import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-251: a payment recorded by mistake is voided, never deleted: who did it and when. */
export class Migration20261229025100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "agestyles_manual_payment" add column if not exists "voided_by" text null, add column if not exists "voided_at" timestamptz null;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table "agestyles_manual_payment" drop column if exists "voided_by", drop column if exists "voided_at";`,
    );
  }
}
