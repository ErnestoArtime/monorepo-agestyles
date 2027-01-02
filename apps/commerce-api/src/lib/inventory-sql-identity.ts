/** Read-only diagnostic for exact inventory identity. No HTTP route and no SKU fallback. */
import { InventoryProjectionError } from "./inventory-page-rules";
import type { StockContext, StockDatabase, StockMembershipPort } from "./inventory-sql-stock";
type Row = Record<string, unknown>;
const offerTables = [
  "offer_inventory_item",
  "offer_inventory_item_link",
  "offer_offer_inventory_item",
  "offer_offer_inventory_item_link",
  "offer_inventory_item_link_offer",
] as const;
const variantTables = [
  "product_variant_inventory_item",
  "product_product_variant_inventory_inventory_item",
  "inventory_inventory_item_product_product_variant",
] as const;
const fixed = [
  "inventory_inventory_item_seller_seller",
  "inventory_item",
  "offer",
  "product_variant",
  "product",
  "product_seller",
  "product_change_action",
  "product_change",
] as const;
const names = new Set<string>([...fixed, ...offerTables, ...variantTables]);
const idSql = (name: string) => {
  if (!names.has(name)) throw new InventoryProjectionError("invalid-source");
  return '"public"."' + name + '"';
};
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const right = (v: unknown) => v === "view" || v === "edit" || v === "manage";
type Column = { table_name: string; column_name: string; data_type: string };
type Link = { table: string; variantKey?: string };
export function discoverInventoryIdentitySchema(rows: Row[]) {
  const tables = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const table = str(row.table_name),
      column = str(row.column_name),
      type = str(row.data_type);
    if (!table || !column || !type || !names.has(table)) continue;
    const found = tables.get(table) ?? new Map();
    if (found.has(column)) throw new InventoryProjectionError("invalid-source");
    found.set(column, type);
    tables.set(table, found);
  }
  const has = (t: string, cols: string[]) =>
    cols.every((c) => {
      const type = tables.get(t)?.get(c);
      if (!type) return false;
      if (c === "id" || c.endsWith("_id") || c === "created_by")
        return ["character varying", "character", "text", "uuid"].includes(type);
      if (c === "deleted_at")
        return ["timestamp with time zone", "timestamp without time zone"].includes(type);
      if (c === "required_quantity")
        return ["numeric", "integer", "bigint", "smallint", "real", "double precision"].includes(
          type,
        );
      return true;
    });
  const unique = (ts: readonly string[], cols: string[]) => ts.filter((t) => has(t, cols));
  if (!fixed.every((t) => tables.has(t))) throw new InventoryProjectionError("invalid-source");
  const required: Record<string, string[]> = {
    inventory_inventory_item_seller_seller: ["seller_id", "inventory_item_id", "deleted_at"],
    inventory_item: ["id", "deleted_at"],
    offer: ["id", "seller_id", "variant_id", "product_id", "sku", "deleted_at"],
    product_variant: ["id", "product_id", "title", "sku", "deleted_at"],
    product: ["id", "title", "thumbnail", "status", "deleted_at"],
    product_seller: ["product_id", "seller_id", "deleted_at"],
    product_change_action: ["product_id", "product_change_id", "action", "deleted_at"],
    product_change: ["id", "created_by", "deleted_at"],
  };
  if (Object.entries(required).some(([t, c]) => !has(t, c)))
    throw new InventoryProjectionError("invalid-source");
  const offer = unique(offerTables, [
    "offer_id",
    "inventory_item_id",
    "required_quantity",
    "deleted_at",
  ]);
  const variants: Link[] = variantTables.flatMap((table) =>
    ["variant_id", "product_variant_id"]
      .filter((key) => has(table, [key, "inventory_item_id", "deleted_at"]))
      .map((variantKey) => ({ table, variantKey })),
  );
  if (offer.length !== 1 || variants.length !== 1)
    throw new InventoryProjectionError("invalid-source");
  return {
    offerTable: offer[0],
    nativeTable: variants[0].table,
    nativeKey: variants[0].variantKey!,
  };
}
type Schema = ReturnType<typeof discoverInventoryIdentitySchema>;
export function inventoryIdentitySql(s: Schema, products = true, offers = true) {
  if (
    !offerTables.includes(s.offerTable as (typeof offerTables)[number]) ||
    !variantTables.includes(s.nativeTable as (typeof variantTables)[number]) ||
    !["variant_id", "product_variant_id"].includes(s.nativeKey)
  )
    throw new InventoryProjectionError("invalid-source");
  const own = `with own_items as (select i.id from public.inventory_item i where i.deleted_at is null and exists(select 1 from public.inventory_inventory_item_seller_seller a where a.seller_id=:seller and a.deleted_at is null and a.inventory_item_id=i.id))`;
  const offered = `${own} select i.id as item_id,o.id as offer_id,o.product_id,o.variant_id,${offers ? "o.sku" : "null"} as offer_sku,l.required_quantity,
 (select count(*) from ${idSql(s.offerTable)} all_links where all_links.offer_id=o.id and all_links.deleted_at is null) as link_count,
 v.product_id as variant_product_id,p.id as verified_product_id,
 ${products ? "v.title" : "null"} as variant_title,${products ? "v.sku" : "null"} as variant_sku,${products ? "p.title" : "null"} as product_title,${products ? "p.thumbnail" : "null"} as thumbnail,${products ? "p.status::text" : "null"} as status
 from own_items i join ${idSql(s.offerTable)} l on l.inventory_item_id=i.id and l.deleted_at is null
 join public.offer o on o.id=l.offer_id and o.seller_id=:seller and o.deleted_at is null
 left join public.product_variant v on v.id=o.variant_id and v.deleted_at is null
 left join public.product p on p.id=v.product_id and p.deleted_at is null order by i.id,o.id`;
  const native = `${own} select i.id as item_id,v.id as variant_id,v.product_id,v.title as variant_title,v.sku as variant_sku,p.title as product_title,p.thumbnail,p.status::text as status,
 (exists(select 1 from public.product_seller ps where ps.product_id=p.id and ps.seller_id=:seller and ps.deleted_at is null)
 or exists(select 1 from public.product_change_action a join public.product_change c on c.id=a.product_change_id and c.deleted_at is null where a.product_id=p.id and a.action='PRODUCT_ADD' and a.deleted_at is null and c.created_by=:seller)) as explicit_owner
 from own_items i join ${idSql(s.nativeTable)} l on l.inventory_item_id=i.id and l.deleted_at is null
 left join public.product_variant v on v.id=l."${s.nativeKey}" and v.deleted_at is null
 left join public.product p on p.id=v.product_id and p.deleted_at is null order by i.id,v.id`;
  return { items: own + " select id from own_items order by id", offered, native };
}
/** Only active, unambiguous exact relations; roles mask before returning identity. */
export function projectInventoryIdentities(
  items: Row[],
  offers: Row[],
  native: Row[],
  products: boolean,
  offerRight: boolean,
) {
  const ids = items.map((i) => str(i.id));
  if (ids.some((i) => !i) || new Set(ids).size !== ids.length)
    throw new InventoryProjectionError("invalid-source");
  const owned = new Set(ids);
  const by = (rows: Row[]) => {
    const out = new Map<string, Row[]>();
    for (const row of rows) {
      const item = str(row.item_id);
      if (!item || !owned.has(item)) throw new InventoryProjectionError("invalid-source");
      out.set(item, [...(out.get(item) ?? []), row]);
    }
    return out;
  };
  const os = by(offers),
    ns = by(native),
    offerIds = new Map<string, number>();
  for (const row of offers) {
    const id = str(row.offer_id);
    if (id) offerIds.set(id, (offerIds.get(id) ?? 0) + 1);
  }
  let partial = false;
  const result = ids.map((itemId) => {
    const oo = os.get(itemId!) ?? [],
      nn = ns.get(itemId!) ?? [];
    const o = oo.length === 1 ? oo[0] : undefined,
      n = nn.length === 1 ? nn[0] : undefined;
    if (oo.length > 1 || nn.length > 1) {
      partial = true;
      return { itemId, state: "unknown" };
    }
    if (
      o &&
      (!str(o.offer_id) ||
        offerIds.get(str(o.offer_id)!) !== 1 ||
        Number(o.required_quantity) !== 1 ||
        Number(o.link_count) !== 1 ||
        !str(o.variant_id) ||
        !str(o.product_id) ||
        o.variant_product_id !== o.product_id ||
        o.verified_product_id !== o.product_id ||
        (products && !str(o.product_title)))
    ) {
      partial = true;
      return { itemId, state: "unknown" };
    }
    if (
      n &&
      (!str(n.variant_id) ||
        !str(n.product_id) ||
        !str(n.product_title) ||
        (o && (n.variant_id !== o.variant_id || n.product_id !== o.product_id)))
    ) {
      partial = true;
      return { itemId, state: "unknown" };
    }
    const identity = o ?? (n?.explicit_owner === true ? n : undefined);
    if (!identity) return { itemId, state: "no-link" };
    return {
      itemId,
      state: o ? "offer" : "native",
      ...(products
        ? {
            productId: identity.product_id,
            variantId: identity.variant_id,
            title: identity.product_title,
            variant: identity.variant_title,
            thumbnail: identity.thumbnail,
            status: identity.status,
            variantSku: identity.variant_sku,
          }
        : {}),
      ...(offerRight && o ? { offerSku: o.offer_sku } : {}),
    };
  });
  return { complete: !partial, rows: result };
}
export async function probeInventorySqlIdentity(
  ctx: StockContext,
  membership: StockMembershipPort,
  db: StockDatabase,
) {
  const { actorId, sellerId, sellerMemberId } = ctx;
  if (ctx.actorType !== "member" || !actorId || !sellerId || !sellerMemberId)
    throw new InventoryProjectionError("unauthorized");
  if (ctx.permissionsEnforced !== true || !right(ctx.permissions?.inventory_items))
    throw new InventoryProjectionError("forbidden");
  const links = await membership({ id: sellerMemberId, seller_id: sellerId, member_id: actorId });
  if (
    links.length !== 1 ||
    links[0].id !== sellerMemberId ||
    links[0].seller_id !== sellerId ||
    links[0].member_id !== actorId
  )
    throw new InventoryProjectionError("forbidden");
  const products = right(ctx.permissions?.products),
    offers = right(ctx.permissions?.offers);
  return db.transaction(async (tx) => {
    await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await tx.raw("SET LOCAL statement_timeout = '10000ms'");
    const { rows } = await tx.raw(
      `select table_name,column_name,data_type from information_schema.columns where table_schema='public' and (table_name in ('inventory_inventory_item_seller_seller','inventory_item','offer','product_variant','product','product_seller','product_change_action','product_change','price','price_set','price_rule','product_attribute','product_attribute_value','product_attribute_value_product','product_category','product_category_product') or table_name in (select table_name from information_schema.columns where table_schema='public' group by table_name having bool_or(column_name in ('inventory_item_id','offer_id','price_set_id','product_attribute_value_id','product_attribute_id')))) order by table_name,ordinal_position`,
    );
    const metadata = rows.filter(
      (r): r is Column => !!str(r.table_name) && !!str(r.column_name) && !!str(r.data_type),
    );
    let s: Schema;
    try {
      s = discoverInventoryIdentitySchema(rows);
    } catch (error) {
      if (!(error instanceof InventoryProjectionError)) throw error;
      return { capability: "unsupported-schema" as const, metadata };
    }
    const sql = inventoryIdentitySql(s, products, offers),
      binding = { seller: sellerId };
    const items = (await tx.raw(sql.items, binding)).rows;
    if (!products && !offers)
      return {
        capability: "observed" as const,
        schema: s,
        metadata,
        complete: true,
        rows: items.map((i) => ({ itemId: i.id, state: "masked" })),
      };
    const o = (await tx.raw(sql.offered, binding)).rows,
      n = products ? (await tx.raw(sql.native, binding)).rows : [];
    return {
      capability: "observed" as const,
      schema: s,
      metadata,
      ...projectInventoryIdentities(items, o, n, products, offers),
    };
  });
}
