/** AG354 SQL commercial facts capability; disposable diagnostic, not paged runtime. */
import { basePrice, type OfferPrice } from "./product-sale-rules";
import { InventoryProjectionError } from "./inventory-page-rules";
import { inventoryIdentitySql, projectInventoryIdentities } from "./inventory-sql-identity";
import type { StockContext, StockDatabase, StockMembershipPort } from "./inventory-sql-stock";

type Row = Record<string, unknown>;
const can = (v: unknown) => v === "view" || v === "edit" || v === "manage";
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const actualSchema = {
  offerTable: "offer_inventory_item",
  nativeTable: "product_variant_inventory_item",
  nativeKey: "variant_id",
};
/** Exact linked USD base, excluding quantity offers, explicit foreign rules and duplicate prices. */
export function sqlOwnedBasePrice(rows: Row[]) {
  const seen = new Set<string>(),
    eligible: OfferPrice[] = [];
  let inconsistent = false;
  for (const r of rows) {
    const id = str(r.id),
      offerId = str(r.offer_id);
    if (!id || !offerId || seen.has(id)) {
      inconsistent = true;
      continue;
    }
    seen.add(id);
    if (
      !Array.isArray(r.price_rules) ||
      r.price_rules.some((rule) => !rule || typeof rule !== "object" || Array.isArray(rule))
    ) {
      inconsistent = true;
      continue;
    }
    const rules = r.price_rules as { attribute: string; value: string }[];
    if (rules.some((rule) => rule.attribute === "offer_id" && rule.value !== offerId)) {
      inconsistent = true;
      continue;
    }
    // Graph uses numbers; PostgreSQL NUMERIC may be decimal strings. Normalize losslessly for this rule.
    const parse = (v: unknown) =>
      v === null
        ? null
        : typeof v === "number" || (typeof v === "string" && v.trim() !== "")
          ? Number(v)
          : NaN;
    const amount = parse(r.amount),
      min = parse(r.min_quantity),
      max = parse(r.max_quantity);
    if (
      amount === null ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      (min !== null && (!Number.isFinite(min) || min < 0)) ||
      (max !== null && (!Number.isFinite(max) || max < 0))
    ) {
      inconsistent = true;
      continue;
    }
    const base = basePrice([
      {
        id,
        amount,
        currency_code: String(r.currency_code),
        min_quantity: min,
        max_quantity: max,
        price_rules: rules,
      },
    ]);
    if (base) eligible.push(base);
  }
  if (eligible.length > 1) inconsistent = true;
  return { price: eligible.length === 1 ? eligible[0].amount : null, complete: !inconsistent };
}
export const commercialSql = {
  prices: `select o.id as offer_id,p.id,p.amount,p.currency_code,p.min_quantity,p.max_quantity,
 coalesce((select jsonb_agg(jsonb_build_object('attribute',r.attribute,'value',r.value) order by r.id) from public.price_rule r where r.price_id=p.id and r.deleted_at is null),'[]'::jsonb) as price_rules
 from public.offer o join public.offer_inventory_item l on l.offer_id=o.id and l.deleted_at is null
 join public.offer_offer_pricing_price op on op.offer_id=o.id and op.deleted_at is null join public.price p on p.id=op.price_id and p.deleted_at is null
 where o.seller_id=:seller and o.deleted_at is null and l.inventory_item_id=:item and l.required_quantity=1
 and (select count(*) from public.offer_inventory_item x where x.offer_id=o.id and x.deleted_at is null)=1
 and exists(select 1 from public.inventory_inventory_item_seller_seller x where x.inventory_item_id=:item and x.seller_id=:seller and x.deleted_at is null)
 order by p.id`,
  attrs: `select av.id,av.name,a.name as attribute_name from public.product_attribute_value_link l
 join public.product_attribute_value av on av.id=l.product_attribute_value_id and av.deleted_at is null
 join public.product_attribute a on a.id=av.attribute_id and a.deleted_at is null
 where l.product_id=:product and l.deleted_at is null order by av.id`,
  categories: `select c.id,c.name from public.product_category_product l join public.product_category c on c.id=l.product_category_id and c.deleted_at is null where l.product_id=:product order by c.id`,
  movement: `select distinct m.location_id from public.agestyles_inventory_movement m
 where m.seller_id=:seller and m.inventory_item_id=:item and m.deleted_at is null and m.created_at>=:from::timestamptz and m.created_at<=:to::timestamptz
 and exists(select 1 from public.inventory_inventory_item_seller_seller x where x.inventory_item_id=m.inventory_item_id and x.seller_id=:seller and x.deleted_at is null)
 and exists(select 1 from public.stock_location_stock_location_seller_seller x where x.stock_location_id=m.location_id and x.seller_id=:seller and x.deleted_at is null)
 order by m.location_id`,
};
export async function probeSqlInventoryCommercial(
  ctx: StockContext,
  membership: StockMembershipPort,
  db: StockDatabase,
  itemId: string,
  asOf: number,
) {
  const { actorId, sellerId, sellerMemberId } = ctx;
  if (ctx.actorType !== "member" || !actorId || !sellerId || !sellerMemberId)
    throw new InventoryProjectionError("unauthorized");
  if (ctx.permissionsEnforced !== true || !can(ctx.permissions?.inventory_items))
    throw new InventoryProjectionError("forbidden");
  const links = await membership({ id: sellerMemberId, seller_id: sellerId, member_id: actorId });
  if (
    links.length !== 1 ||
    links[0].id !== sellerMemberId ||
    links[0].seller_id !== sellerId ||
    links[0].member_id !== actorId
  )
    throw new InventoryProjectionError("forbidden");
  if (!itemId || !Number.isSafeInteger(asOf) || asOf < 0)
    throw new InventoryProjectionError("invalid-query");
  const products = can(ctx.permissions?.products),
    offers = can(ctx.permissions?.offers);
  return db.transaction(async (tx) => {
    await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await tx.raw("SET LOCAL statement_timeout = '10000ms'");
    const bindings = { seller: sellerId, item: itemId };
    const sql = inventoryIdentitySql(actualSchema, products, offers);
    const items = (await tx.raw(sql.items, bindings)).rows;
    if (!items.some((row) => row.id === itemId)) throw new InventoryProjectionError("forbidden");
    const projected =
      products || offers
        ? projectInventoryIdentities(
            items,
            (await tx.raw(sql.offered, bindings)).rows,
            products ? (await tx.raw(sql.native, bindings)).rows : [],
            products,
            offers,
          )
        : { complete: true, rows: [] };
    if (!projected.complete) throw new InventoryProjectionError("invalid-source");
    const identity = projected.rows.find((row) => row.itemId === itemId);
    const product = identity && "productId" in identity ? str(identity.productId) : undefined;
    const attrs = products && product ? (await tx.raw(commercialSql.attrs, { product })).rows : [];
    const categories =
      products && product ? (await tx.raw(commercialSql.categories, { product })).rows : [];
    if (
      new Set(attrs.map((r) => r.id)).size !== attrs.length ||
      new Set(categories.map((r) => r.id)).size !== categories.length
    )
      throw new InventoryProjectionError("invalid-source");
    const priceRows =
      offers && identity?.state === "offer"
        ? (await tx.raw(commercialSql.prices, bindings)).rows
        : [];
    const price = sqlOwnedBasePrice(priceRows);
    if (!price.complete) throw new InventoryProjectionError("invalid-source");
    const activity = (
      await tx.raw(commercialSql.movement, {
        ...bindings,
        from: new Date(asOf - 30 * 86400000).toISOString(),
        to: new Date(asOf).toISOString(),
      })
    ).rows.map((r) => str(r.location_id));
    if (activity.some((id) => !id)) throw new InventoryProjectionError("invalid-source");
    return {
      identity,
      ...(products ? { attrs, categories } : {}),
      ...(offers ? { price: price.price, priceRows } : {}),
      activity,
    };
  });
}
