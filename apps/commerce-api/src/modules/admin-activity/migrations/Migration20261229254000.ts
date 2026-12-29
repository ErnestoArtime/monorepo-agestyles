import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** AG-254: what the administration did. Additive: one new table. */
export class Migration20261229254000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_admin_log" ("id" text not null, "actor_id" text not null, "area" text not null, "action" text not null, "target_id" text null, "detail" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "agestyles_admin_log_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_admin_log_deleted_at" ON "agestyles_admin_log" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_admin_log_created" ON "agestyles_admin_log" ("created_at") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_admin_log_target" ON "agestyles_admin_log" ("target_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "agestyles_admin_log" cascade;`);
  }
}
