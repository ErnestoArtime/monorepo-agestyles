import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-256: a store can also say no. Additive: the choices already made stay as «shown». */
export class Migration20261230120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "agestyles_restock_watch" add column if not exists "mode" text not null default 'shown';`,
    );
  }

  override async down(): Promise<void> {
    // Before this, a row always meant «on».
    this.addSql(`delete from "agestyles_restock_watch" where "mode" <> 'shown';`);
    this.addSql(`alter table if exists "agestyles_restock_watch" drop column if exists "mode";`);
  }
}
