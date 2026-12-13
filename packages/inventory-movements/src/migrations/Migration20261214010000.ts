import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261214010000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table agestyles_supplier (
      seller_id text not null, id text not null, reference text not null,
      name text not null, contact text, archived boolean not null default false,
      created_by text not null, created_at timestamptz not null default now(),
      primary key (seller_id,id), unique (seller_id,reference)
    )`);
    this.addSql(`create table agestyles_purchase (
      seller_id text not null, id text not null, supplier_id text not null,
      currency text not null check (currency in ('CUP','USD')),
      lines jsonb not null check (jsonb_array_length(lines) between 1 and 500),
      status text not null default 'draft' check (status in ('draft','confirmed','cancelled')),
      supplier_name text, total_minor numeric(30,0),
      created_at timestamptz not null default now(), created_by text not null,
      confirmed_at timestamptz, confirmed_by text, cancelled_at timestamptz, cancelled_by text,
      primary key (seller_id,id),
      foreign key (seller_id,supplier_id) references agestyles_supplier(seller_id,id)
    )`);
    this.addSql(
      "create index agestyles_purchase_latest on agestyles_purchase(seller_id,created_at desc)",
    );
  }
  override async down(): Promise<void> {
    this.addSql("drop table agestyles_purchase");
    this.addSql("drop table agestyles_supplier");
  }
}
