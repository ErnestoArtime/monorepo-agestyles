import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261201120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "agestyles_manual_payment" add column "receipt_image" text null, add column "has_receipt_image" boolean not null default false;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table "agestyles_manual_payment" drop column "receipt_image", drop column "has_receipt_image";`,
    );
  }
}
