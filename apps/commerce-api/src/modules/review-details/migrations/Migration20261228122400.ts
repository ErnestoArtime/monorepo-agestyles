import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-224: signature, report and moderation of a review. Additive: one new table. */
export class Migration20261228122400 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_review_detail" ("id" text not null, "review_id" text not null, "anonymous" boolean not null default false, "edited_at" timestamptz null, "reported_at" timestamptz null, "report_reason" text null, "moderated_at" timestamptz null, "moderated_by" text null, "moderation_reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_review_detail_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_review_detail_deleted_at" ON "agestyles_review_detail" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_review_detail_review" ON "agestyles_review_detail" ("review_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_review_detail" cascade;`);
  }
}
