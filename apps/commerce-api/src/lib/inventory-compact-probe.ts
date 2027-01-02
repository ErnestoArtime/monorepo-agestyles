/** AG356 compact Inventory diagnostic, not a runtime endpoint. One bounded SQL envelope + shared exact rules. */
import type {
  CatalogProduct,
  InventoryItem,
  InventoryOffer,
} from "@agestyles/domain/inventory-analysis" with { "resolution-mode": "import" };
import {
  inventoryPage,
  inventoryExportRows,
  InventoryProjectionError,
  type InventoryPageQuery,
  type InventoryScope,
  type InventorySourceRow,
} from "./inventory-page-rules";
import { projectInventoryIdentities } from "./inventory-sql-identity";
import { sqlOwnedBasePrice } from "./inventory-sql-commercial";
import { inventorySourceRevision, assertInventoryRevision } from "./inventory-page-session";
import type { StockContext, StockDatabase, StockMembershipPort } from "./inventory-sql-stock";
type Row = Record<string, unknown>;
type Source = {
  items: Row[];
  warehouses: Row[];
  levels: Row[];
  offered: Row[];
  native: Row[];
  products: Row[];
  prices: Row[];
  activity: Row[];
  itemCount: number;
  issues: number;
  levelCount: number;
  activityLoaded: boolean;
};
const columns = {
  items: ["id", "sku"],
  warehouses: ["id", "name"],
  levels: ["inventory_item_id", "location_id", "physical", "reserved"],
  offered: [
    "item_id",
    "offer_id",
    "product_id",
    "variant_id",
    "offer_sku",
    "required_quantity",
    "link_count",
    "variant_product_id",
    "verified_product_id",
    "variant_title",
    "variant_sku",
    "product_title",
    "status",
  ],
  native: [
    "item_id",
    "variant_id",
    "product_id",
    "variant_title",
    "variant_sku",
    "product_title",
    "status",
    "explicit_owner",
  ],
  products: ["id", "title", "status", "categories", "product_attribute_values", "photo_revision"],
  prices: [
    "offer_id",
    "id",
    "amount",
    "currency_code",
    "min_quantity",
    "max_quantity",
    "price_rules",
  ],
  activity: ["inventory_item_id", "location_id"],
} as const;
export function decodeCompactInventory(wire: unknown): Source {
  if (!wire || typeof wire !== "object" || Array.isArray(wire))
    throw new InventoryProjectionError("invalid-source");
  const raw = wire as Row;
  if (raw.format !== "tuple-v1") throw new InventoryProjectionError("invalid-source");
  const fieldsAllowed = new Set([
    "format",
    "itemCount",
    "levelCount",
    "issues",
    "activityLoaded",
    ...Object.keys(columns),
  ]);
  if (
    Object.keys(raw).some((key) => !fieldsAllowed.has(key)) ||
    typeof raw.activityLoaded !== "boolean"
  )
    throw new InventoryProjectionError("invalid-source");
  for (const key of ["itemCount", "levelCount", "issues"]) count(raw[key]);
  const out: Row = { ...raw };
  for (const [name, fields] of Object.entries(columns)) {
    const input = raw[name];
    if (!Array.isArray(input)) throw new InventoryProjectionError("invalid-source");
    out[name] = input.map((tuple) => {
      if (!Array.isArray(tuple) || tuple.length !== fields.length)
        throw new InventoryProjectionError("invalid-source");
      return Object.fromEntries(fields.map((field, i) => [field, tuple[i]]));
    });
  }
  return out as unknown as Source;
}
const LIMIT = 20000;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const records = (v: unknown): Row[] =>
  Array.isArray(v)
    ? v.filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r))
    : [];
const asRight = (v: unknown): InventoryScope["inventory"] =>
  v === "view" || v === "edit" || v === "manage" ? v : "none";
const can = (v: unknown) => asRight(v) !== "none";
const count = (v: unknown) => {
  if (typeof v !== "number" && !(typeof v === "string" && v.trim()))
    throw new InventoryProjectionError("invalid-source");
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new InventoryProjectionError("invalid-source");
  return n;
};
export function compactInventorySql(
  products: boolean,
  offers: boolean,
  activity: boolean,
  format: "tuple" | "object" = "tuple",
  revision = false,
) {
  const enabled = (name: string) =>
    name === "offered"
      ? products || offers
      : name === "native" || name === "products"
        ? products
        : name === "prices"
          ? offers
          : name === "activity"
            ? activity
            : true;
  const aggregates = Object.entries(columns)
    .map(([name, fields]) => {
      if (!enabled(name)) return `'${name}','[]'::jsonb`;
      const record =
        format === "tuple"
          ? `jsonb_build_array(${fields.map((field) => "t." + field).join(",")})`
          : "to_jsonb(t)";
      return `'${name}',(select coalesce(jsonb_agg(${record}),'[]'::jsonb) from ${name} t)`;
    })
    .join(",");

  const productCols = products
    ? "v.title as variant_title,v.sku as variant_sku,p.title as product_title,p.status::text as status"
    : "null as variant_title,null as variant_sku,null as product_title,null as status";
  const cte = `with item_links as materialized(select inventory_item_id from public.inventory_inventory_item_seller_seller where seller_id=:seller and deleted_at is null),
 warehouse_links as materialized(select stock_location_id from public.stock_location_stock_location_seller_seller where seller_id=:seller and deleted_at is null),
 items as materialized(select i.id,i.sku from public.inventory_item i where i.deleted_at is null and exists(select 1 from item_links l where l.inventory_item_id=i.id) order by i.id limit ${LIMIT + 1}),
 warehouses as materialized(select w.id,w.name from public.stock_location w where w.deleted_at is null and exists(select 1 from warehouse_links l where l.stock_location_id=w.id)),
 levels as materialized(select l.inventory_item_id,l.location_id,l.stocked_quantity::text as physical,l.reserved_quantity::text as reserved from public.inventory_level l join items i on i.id=l.inventory_item_id join warehouses w on w.id=l.location_id where l.deleted_at is null order by i.id,l.location_id limit ${LIMIT + 1}),
 offered as materialized(${
   products || offers
     ? `select i.id as item_id,o.id as offer_id,o.product_id,o.variant_id,${offers ? "o.sku" : "null"} as offer_sku,l.required_quantity::text as required_quantity,
 (select count(*) from public.offer_inventory_item x where x.offer_id=o.id and x.deleted_at is null) as link_count,v.product_id as variant_product_id,p.id as verified_product_id,${productCols}
 from items i join public.offer_inventory_item l on l.inventory_item_id=i.id and l.deleted_at is null join public.offer o on o.id=l.offer_id and o.seller_id=:seller and o.deleted_at is null
 left join public.product_variant v on v.id=o.variant_id and v.deleted_at is null left join public.product p on p.id=v.product_id and p.deleted_at is null`
     : "select null::text item_id,null::text offer_id,null::text product_id where false"
 }),
 native as materialized(${
   products
     ? `select i.id as item_id,v.id as variant_id,v.product_id,v.title as variant_title,v.sku as variant_sku,p.title as product_title,p.status::text as status,
 (exists(select 1 from public.product_seller ps where ps.product_id=p.id and ps.seller_id=:seller and ps.deleted_at is null) or exists(select 1 from public.product_change_action a join public.product_change c on c.id=a.product_change_id and c.deleted_at is null where a.product_id=p.id and a.action='PRODUCT_ADD' and a.deleted_at is null and c.created_by=:seller)) as explicit_owner
 from items i join public.product_variant_inventory_item l on l.inventory_item_id=i.id and l.deleted_at is null left join public.product_variant v on v.id=l.variant_id and v.deleted_at is null left join public.product p on p.id=v.product_id and p.deleted_at is null`
     : "select null::text item_id,null::text product_id,false explicit_owner where false"
 }),
 product_ids as materialized(${products ? "select product_id from offered where variant_product_id=product_id and verified_product_id=product_id and link_count=1 and required_quantity::numeric=1 union select product_id from native where explicit_owner" : "select null::text product_id where false"}),
 products as materialized(${
   products
     ? `select p.id,p.title,p.status::text as status,${revision ? "md5(case when p.thumbnail is null then 'N' else 'V'||p.thumbnail end)" : "null"} as photo_revision,
 coalesce((select jsonb_agg(jsonb_build_object('name',c.name) order by c.id) from public.product_category_product l join public.product_category c on c.id=l.product_category_id and c.deleted_at is null where l.product_id=p.id),'[]'::jsonb) as categories,
 coalesce((select jsonb_agg(jsonb_build_object('name',av.name,'attribute',jsonb_build_object('name',a.name)) order by av.id) from public.product_attribute_value_link l join public.product_attribute_value av on av.id=l.product_attribute_value_id and av.deleted_at is null join public.product_attribute a on a.id=av.attribute_id and a.deleted_at is null where l.product_id=p.id and l.deleted_at is null),'[]'::jsonb) as product_attribute_values
 from product_ids x join public.product p on p.id=x.product_id and p.deleted_at is null`
     : "select null::text id where false"
 }),
 prices as materialized(${
   offers
     ? `select o.offer_id,p.id,p.amount::text as amount,p.currency_code,p.min_quantity::text as min_quantity,p.max_quantity::text as max_quantity,
 coalesce((select jsonb_agg(jsonb_build_object('attribute',r.attribute,'value',r.value) order by r.id) from public.price_rule r where r.price_id=p.id and r.deleted_at is null),'[]'::jsonb) as price_rules
 from offered o join public.offer_offer_pricing_price l on l.offer_id=o.offer_id and l.deleted_at is null join public.price p on p.id=l.price_id and p.deleted_at is null`
     : "select null::text offer_id where false"
 }),
 activity as materialized(${activity ? `select distinct l.inventory_item_id,l.location_id from levels l join public.agestyles_inventory_movement m on m.inventory_item_id=l.inventory_item_id and m.location_id=l.location_id and m.seller_id=:seller and m.deleted_at is null and m.created_at>=:from::timestamptz and m.created_at<=:to::timestamptz` : "select null::text inventory_item_id,null::text location_id where false"}),
 issues as (
 select
 (select count(*) from (select inventory_item_id from item_links group by inventory_item_id having count(*)>1) a)+
 (select count(*) from (select stock_location_id from warehouse_links group by stock_location_id having count(*)>1) a)+
 (select count(*) from item_links l where not exists(select 1 from public.inventory_item i where i.id=l.inventory_item_id and i.deleted_at is null))+
 (select count(*) from warehouse_links l where not exists(select 1 from warehouses w where w.id=l.stock_location_id)) as n
 )
 select jsonb_build_object(
 'format','${format === "tuple" ? "tuple-v1" : "object-v1"}','itemCount',(select count(*) from item_links),'levelCount',(select count(*) from levels),'issues',(select n from issues),'activityLoaded',${activity ? "true" : "false"},
 ${aggregates}
 ) as result`;
  return cte;
}
export async function projectCompactInventory(
  ctx: StockContext,
  source: Source,
  query: InventoryPageQuery,
  exportSelection = false,
) {
  const products = can(ctx.permissions?.products),
    prices = can(ctx.permissions?.offers);
  const {
    catalogIndex,
    levelFact,
    inventorySearch,
    admits,
    totals,
    inventoryFacetChoices,
    breakdown,
  } = await import("@agestyles/domain/inventory-analysis");
  const rules = {
    search: inventorySearch,
    admits,
    totals,
    facets: inventoryFacetChoices,
    breakdown,
  };
  if (!ctx.sellerId || !ctx.actorId) throw new InventoryProjectionError("unauthorized");
  if (ctx.permissionsEnforced !== true || !can(ctx.permissions?.inventory_items))
    throw new InventoryProjectionError("forbidden");
  const scope: InventoryScope = {
    sellerId: ctx.sellerId,
    memberId: ctx.actorId,
    permissionsEnforced: true,
    inventory: asRight(ctx.permissions?.inventory_items),
    products: asRight(ctx.permissions?.products),
    offers: asRight(ctx.permissions?.offers),
    itemIds: new Set(),
    warehouseIds: new Set(),
    productIds: new Set(),
    publicProductIds: new Set(),
  };
  const partial = (reason: "limit" | "inconsistent-source") => ({
    page: inventoryPage(scope, { rows: [], complete: false, partialReason: reason }, query, rules),
    exportRows: undefined,
  });
  if (count(source.itemCount) > LIMIT || count(source.levelCount) > LIMIT) return partial("limit");
  const items = source.items,
    warehouses = source.warehouses;
  if (
    count(source.issues) !== 0 ||
    items.length !== source.itemCount ||
    source.levels.length !== source.levelCount
  )
    return partial("inconsistent-source");
  function index(rows: Row[], key: string) {
    const map = new Map<string, Row>();
    for (const row of rows) {
      const id = str(row[key]);
      if (!id || map.has(id)) throw new InventoryProjectionError("invalid-source");
      map.set(id, row);
    }
    return map;
  }
  const own = index(items, "id"),
    places = index(warehouses, "id"),
    catalog = index(source.products, "id");
  scope.itemIds = new Set(own.keys());
  scope.warehouseIds = new Set(places.keys());
  const identities = projectInventoryIdentities(
    items,
    products || prices ? source.offered : [],
    products ? source.native : [],
    products,
    prices,
  );
  if (!identities.complete) return partial("inconsistent-source");
  const byItem = new Map(identities.rows.map((row) => [row.itemId, row as Row]));
  const offersByItem = new Map(source.offered.map((row) => [str(row.item_id), row]));
  const priceByOffer = new Map<string, Row[]>();
  const allowedOfferIds = new Set(source.offered.map((row) => str(row.offer_id)));
  if (prices)
    for (const row of source.prices) {
      const id = str(row.offer_id);
      if (!id || !allowedOfferIds.has(id)) throw new InventoryProjectionError("invalid-source");
      priceByOffer.set(id, [...(priceByOffer.get(id) ?? []), row]);
    }
  const levels = new Map<string, Row[]>(),
    levelKeys = new Set<string>();
  for (const row of source.levels) {
    const i = str(row.inventory_item_id),
      w = str(row.location_id),
      key = JSON.stringify([i, w]);
    if (!i || !w || !own.has(i) || !places.has(w) || levelKeys.has(key))
      return partial("inconsistent-source");
    levelKeys.add(key);
    levels.set(i, [...(levels.get(i) ?? []), row]);
  }
  for (const rows of levels.values())
    rows.sort((a, b) => String(a.location_id).localeCompare(String(b.location_id)));
  const allowedProducts = new Set(
    identities.rows.flatMap((row) =>
      "productId" in row && str(row.productId) ? [str(row.productId)] : [],
    ),
  );
  if ([...catalog.keys()].some((id) => !allowedProducts.has(id)))
    return partial("inconsistent-source");
  const moved = new Set<string>();
  if (source.activityLoaded)
    for (const row of source.activity) {
      const key = JSON.stringify([row.inventory_item_id, row.location_id]);
      if (!levelKeys.has(key)) return partial("inconsistent-source");
      moved.add(key);
    }
  const sourceRows: InventorySourceRow[] = [];
  for (const [id, itemRow] of [...own].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const identity = byItem.get(id),
      productId = products ? str(identity?.productId) : undefined,
      variantId = str(identity?.variantId),
      p = productId ? catalog.get(productId) : undefined;
    if (productId && !p) return partial("inconsistent-source");
    if (p && productId) (scope.productIds as Set<string>).add(productId);
    const variantSku = str(identity?.variantSku),
      ownSku = str(itemRow.sku),
      offer = offersByItem.get(id),
      offerId = str(offer?.offer_id);
    const amount =
      prices && offerId
        ? sqlOwnedBasePrice(priceByOffer.get(offerId) ?? [])
        : { price: null, complete: true };
    if (!amount.complete) return partial("inconsistent-source");
    const item: InventoryItem = {
      id,
      sku: ownSku,
      ...(p && productId && variantId
        ? {
            variants: [
              {
                id: variantId,
                sku: variantSku,
                title: str(identity?.variant),
                product: { id: productId },
              },
            ],
          }
        : {}),
    };
    const product: CatalogProduct | undefined =
      p && productId
        ? {
            id: productId,
            title: str(p.title),
            status: str(p.status),
            categories: records(p.categories).map((row) => ({ name: String(row.name ?? "") })),
            product_attribute_values: records(p.product_attribute_values).map((row) => ({
              name: String(row.name ?? ""),
              attribute: { name: str((row.attribute as Row | undefined)?.name) },
            })),
            variants: variantId
              ? [{ id: variantId, title: str(identity?.variant), sku: variantSku }]
              : [],
          }
        : undefined;
    const priced: InventoryOffer[] =
      product && variantId && offerId
        ? [
            {
              product_id: product.id,
              variant_id: variantId,
              sku: prices ? (str(offer?.offer_sku) ?? null) : null,
              price: amount.price,
              currency_code: "usd",
              available: null,
            },
          ]
        : [];
    const facts = catalogIndex(product ? [product] : [], priced)(item);
    for (const level of levels.get(id) ?? [{}]) {
      const locationId = str(level.location_id),
        parse = (v: unknown) =>
          typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN;
      const physical = parse(level.physical),
        reserved = parse(level.reserved);
      if (
        locationId &&
        (!Number.isFinite(physical) ||
          !Number.isFinite(reserved) ||
          physical < 0 ||
          reserved < 0 ||
          physical > Number.MAX_SAFE_INTEGER ||
          reserved > Number.MAX_SAFE_INTEGER)
      )
        return partial("inconsistent-source");
      const fact = levelFact(
        { ...facts.fields, productId: product?.id, price: amount.price },
        {
          location_id: locationId,
          stocked_quantity: locationId ? physical : undefined,
          reserved_quantity: locationId ? reserved : undefined,
          location: locationId ? { name: str(places.get(locationId)?.name) } : undefined,
        },
        source.activityLoaded ? moved.has(JSON.stringify([id, locationId ?? null])) : undefined,
      );
      sourceRows.push({
        sellerId: ctx.sellerId,
        inventoryItemId: id,
        locationId,
        title: facts.name?.product
          ? [facts.name.product, facts.name.variant].filter(Boolean).join(" · ")
          : ownSku || "Artículo",
        sku: facts.sku,
        name: facts.name,
        inventorySku: ownSku,
        catalogSkus: product && variantSku ? [variantSku] : undefined,
        publicIdentity: { title: ownSku || "Artículo", sku: ownSku ?? "" },
        priceSellerId: offerId ? ctx.sellerId : undefined,
        fact,
      });
      if (sourceRows.length > LIMIT) return partial("limit");
    }
  }
  const src = { rows: sourceRows, complete: true };
  return {
    page: inventoryPage(scope, src, query, rules),
    exportRows: exportSelection ? inventoryExportRows(scope, src, query, rules) : undefined,
  };
}
export async function readCompactInventory(
  ctx: StockContext,
  membership: StockMembershipPort,
  db: StockDatabase,
  query: InventoryPageQuery,
  asOf?: number,
  exportSelection = false,
  revisionOptions?: { key: string; expected?: string },
) {
  if (ctx.actorType !== "member" || !ctx.actorId || !ctx.sellerId || !ctx.sellerMemberId)
    throw new InventoryProjectionError("unauthorized");
  if (ctx.permissionsEnforced !== true || !can(ctx.permissions?.inventory_items))
    throw new InventoryProjectionError("forbidden");
  const links = await membership({
    id: ctx.sellerMemberId,
    seller_id: ctx.sellerId,
    member_id: ctx.actorId,
  });
  if (
    links.length !== 1 ||
    links[0].id !== ctx.sellerMemberId ||
    links[0].seller_id !== ctx.sellerId ||
    links[0].member_id !== ctx.actorId
  )
    throw new InventoryProjectionError("forbidden");
  if (asOf !== undefined && (!Number.isSafeInteger(asOf) || asOf < 0))
    throw new InventoryProjectionError("invalid-query");
  return db.transaction(async (tx) => {
    await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await tx.raw("SET LOCAL statement_timeout = '10000ms'");
    await tx.raw("SET LOCAL jit=off");
    const start = performance.now();
    const result = await tx.raw(
      compactInventorySql(
        can(ctx.permissions?.products),
        can(ctx.permissions?.offers),
        asOf !== undefined,
        "tuple",
        !!revisionOptions,
      ),
      {
        seller: ctx.sellerId,
        from: asOf === undefined ? null : new Date(asOf - 30 * 86400000).toISOString(),
        to: asOf === undefined ? null : new Date(asOf).toISOString(),
      },
    );
    if (result.rows.length !== 1) throw new InventoryProjectionError("invalid-source");
    const wire = result.rows[0].result;
    const source = decodeCompactInventory(wire);
    const revision = revisionOptions
      ? inventorySourceRevision(wire, revisionOptions.key)
      : undefined;
    if (revision) assertInventoryRevision(revisionOptions?.expected, revision);
    const sqlMs = performance.now() - start,
      bytes = Buffer.byteLength(JSON.stringify(wire));
    const at = performance.now(),
      out = await projectCompactInventory(ctx, source, query, exportSelection);
    // Thumbnails are display-only, hydrate authorized page IDs in the same repeatable snapshot.
    const ids = [
      ...new Set(
        out.page.groups.flatMap((g) => g.rows.flatMap((r) => (r.name ? [r.name.id] : []))),
      ),
    ];
    if (ids.length) {
      const { rows } = await tx.raw(
        "select id,thumbnail from public.product where id=any(:ids::text[]) and deleted_at is null",
        { ids },
      );
      const thumb = new Map(rows.map((row) => [row.id, row.thumbnail]));
      if (thumb.size !== ids.length || ids.some((id) => !thumb.has(id)))
        throw new InventoryProjectionError("invalid-source");
      for (const g of out.page.groups)
        for (const r of g.rows)
          if (r.name) r.name.thumbnail = thumb.get(r.name.id) as string | null;
    }
    return {
      ...out,
      ...(revision ? { revision } : {}),
      diagnostic: {
        sqlMs,
        projectionAndHydrationMs: performance.now() - at,
        compactBytes: bytes,
        hydratedProducts: ids.length,
        pageBytes: Buffer.byteLength(JSON.stringify(out.page)),
        queries: ids.length ? 2 : 1,
      },
    };
  });
}
