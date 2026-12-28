import { Migration } from "@medusajs/framework/mikro-orm/migrations";

const STAMPS = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`;

export class Migration20261228080223 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "agestyles_catalog_request" ("id" text not null, "seller_id" text not null, "requested_by" text not null, "status" text check ("status" in ('draft', 'received', 'preparing', 'needs_info', 'ready', 'rejected', 'canceled')) not null default 'draft', "currency" text check ("currency" in ('usd', 'cup')) not null, "note" text null, "links" jsonb not null, "sent_at" timestamptz null, "closed_at" timestamptz null, "files_deleted_at" timestamptz null, ${STAMPS}, constraint "agestyles_catalog_request_pkey" primary key ("id"));`,
    );
    this.addSql(
      `create table if not exists "agestyles_catalog_request_file" ("id" text not null, "request_id" text not null, "name" text not null, "mime" text not null, "size" integer not null, "sha256" text not null, ${STAMPS}, constraint "agestyles_catalog_request_file_pkey" primary key ("id"));`,
    );
    this.addSql(
      `create table if not exists "agestyles_catalog_request_content" ("id" text not null, "file_id" text not null, "content" text not null, ${STAMPS}, constraint "agestyles_catalog_request_content_pkey" primary key ("id"));`,
    );
    this.addSql(
      `create table if not exists "agestyles_catalog_request_message" ("id" text not null, "request_id" text not null, "author" text check ("author" in ('store', 'admin')) not null, "author_id" text not null, "body" text null, "status" text null, "attempt" text null, ${STAMPS}, constraint "agestyles_catalog_request_message_pkey" primary key ("id"));`,
    );
    for (const table of [
      "agestyles_catalog_request",
      "agestyles_catalog_request_file",
      "agestyles_catalog_request_content",
      "agestyles_catalog_request_message",
    ])
      this.addSql(
        `CREATE INDEX IF NOT EXISTS "IDX_${table}_deleted_at" ON "${table}" ("deleted_at") WHERE deleted_at IS NULL;`,
      );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_catalog_request_open_unique" ON "agestyles_catalog_request" ("seller_id") WHERE deleted_at IS NULL AND status IN ('draft', 'received', 'preparing', 'needs_info');`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_catalog_request_status" ON "agestyles_catalog_request" ("status") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_catalog_request_file_request" ON "agestyles_catalog_request_file" ("request_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agestyles_catalog_request_content_file_unique" ON "agestyles_catalog_request_content" ("file_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_agestyles_catalog_request_message_request" ON "agestyles_catalog_request_message" ("request_id") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    for (const table of [
      "agestyles_catalog_request_message",
      "agestyles_catalog_request_content",
      "agestyles_catalog_request_file",
      "agestyles_catalog_request",
    ])
      this.addSql(`drop table if exists "${table}" cascade;`);
  }
}
