/** Experimental read-only inventory stock projection (AG-341).
 * Not a route. Stock-only; product names, prices, search and Excel are deliberately absent.
 * SQL never consumes a seller ID from query/body. Membership and inventory right are checked
 * before opening a repeatable/read-only transaction. Schema discovery is fail-closed.
 */
import {
  InventoryProjectionError,
  INVENTORY_PAGE_LIMIT,
  type StockFilter,
} from "./inventory-page-rules";

type Row = Record<string, unknown>;
export type StockSql = {
  raw(statement: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }>;
};
export type StockDatabase = {
  transaction<T>(work: (transaction: StockSql) => Promise<T>): Promise<T>;
};
export type StockContext = {
  actorType?: string;
  actorId?: string;
  sellerId?: string;
  sellerMemberId?: string;
  permissionsEnforced?: boolean;
  permissions?: Record<string, string | undefined>;
};
type Member = { id: string; seller_id: string; member_id: string };
export type StockMembershipPort = (filters: {
  id: string;
  seller_id: string;
  member_id: string;
}) => Promise<Member[]>;
export type StockSqlQuery = {
  stock: StockFilter;
  warehouse?: string;
  offset: number;
  limit: number;
};
type Schema = { itemsLink: string; warehousesLink: string };
const itemLinks = [
  "inventory_inventory_item_seller_seller",
  "seller_seller_inventory_inventory_item",
] as const;
const warehouseLinks = [
  "stock_location_stock_location_seller_seller",
  "seller_seller_stock_location_stock_location",
] as const;
const staticTables = ["inventory_item", "inventory_level", "stock_location"] as const;
const tables = [...itemLinks, ...warehouseLinks, ...staticTables];
const allowed = new Set<string>(tables);
const idSql = (name: string) => {
  if (!allowed.has(name)) throw new InventoryProjectionError("invalid-source");
  return '"public"."' + name + '"';
};
const inventoryRights = ["view", "edit", "manage"];

export function discoverStockSchema(rows: Row[]): Schema {
  const mapped = new Map<string, Map<string, string>>();
  for (const row of rows) {
    if (
      typeof row.table_name !== "string" ||
      !allowed.has(row.table_name) ||
      typeof row.column_name !== "string" ||
      typeof row.data_type !== "string"
    )
      continue;
    const cols = mapped.get(row.table_name) ?? new Map<string, string>();
    if (cols.has(row.column_name)) throw new InventoryProjectionError("invalid-source");
    cols.set(row.column_name, row.data_type);
    mapped.set(row.table_name, cols);
  }
  const requireCols = (table: string, keys: string[]) => {
    const cols = mapped.get(table);
    if (!cols || keys.some((key) => !cols.has(key)))
      throw new InventoryProjectionError("invalid-source");
    for (const key of keys) {
      const type = cols.get(key)!;
      if (
        key === "deleted_at" &&
        !["timestamp without time zone", "timestamp with time zone"].includes(type)
      )
        throw new InventoryProjectionError("invalid-source");
      if (
        (key === "id" || key.endsWith("_id") || key === "sku" || key === "name") &&
        !["character varying", "character", "text", "uuid"].includes(type)
      )
        throw new InventoryProjectionError("invalid-source");
    }
    return cols;
  };
  const unique = (choices: readonly string[]) => {
    const present = choices.filter((name) => mapped.has(name));
    if (present.length !== 1) throw new InventoryProjectionError("invalid-source");
    return present[0];
  };
  const iLink = unique(itemLinks),
    wLink = unique(warehouseLinks);
  requireCols(iLink, ["seller_id", "inventory_item_id", "deleted_at"]);
  requireCols(wLink, ["seller_id", "stock_location_id", "deleted_at"]);
  requireCols("inventory_item", ["id", "sku", "deleted_at"]);
  const levels = requireCols("inventory_level", [
    "inventory_item_id",
    "location_id",
    "stocked_quantity",
    "reserved_quantity",
    "deleted_at",
  ]);
  for (const name of ["stocked_quantity", "reserved_quantity"]) {
    if (
      !["smallint", "integer", "bigint", "numeric", "real", "double precision"].includes(
        levels.get(name)!,
      )
    )
      throw new InventoryProjectionError("invalid-source");
  }
  requireCols("stock_location", ["id", "name", "deleted_at"]);
  return { itemsLink: iLink, warehousesLink: wLink };
}

const possibleStock = ["all", "empty", "low", "available", "unknown"];
const validateQuery = (q: StockSqlQuery) => {
  if (
    !possibleStock.includes(q.stock) ||
    !Number.isSafeInteger(q.offset) ||
    q.offset < 0 ||
    !Number.isSafeInteger(q.limit) ||
    q.limit < 1 ||
    q.limit > INVENTORY_PAGE_LIMIT ||
    (q.warehouse !== undefined &&
      (typeof q.warehouse !== "string" || !q.warehouse || q.warehouse.length > 160))
  )
    throw new InventoryProjectionError("invalid-query");
};
/** Dynamic identifiers originate only from the exact known schema allowlist, never user input. */
export function scopedStockSql(schema: Schema) {
  if (
    !itemLinks.includes(schema.itemsLink as (typeof itemLinks)[number]) ||
    !warehouseLinks.includes(schema.warehousesLink as (typeof warehouseLinks)[number])
  )
    throw new InventoryProjectionError("invalid-source");
  const item = idSql(schema.itemsLink),
    warehouse = idSql(schema.warehousesLink);
  const cte = `
    with own_item_links as (
      select inventory_item_id from ${item} where seller_id=:seller and deleted_at is null
    ), own_warehouse_links as (
      select stock_location_id from ${warehouse} where seller_id=:seller and deleted_at is null
    ), own_items as (
      select i.id,i.sku from public.inventory_item i
      where i.deleted_at is null and exists (select 1 from own_item_links link where link.inventory_item_id=i.id)
    ), own_warehouses as (
      select w.id,w.name from public.stock_location w
      where w.deleted_at is null and exists (select 1 from own_warehouse_links link where link.stock_location_id=w.id)
    ), own_levels as (
      select l.inventory_item_id,l.location_id,l.stocked_quantity,l.reserved_quantity
      from public.inventory_level l
      join own_items i on i.id=l.inventory_item_id
      join own_warehouses w on w.id=l.location_id
      where l.deleted_at is null
    ), stocks as (
      select i.id as item_id, i.sku, l.location_id,
        case when l.location_id is null then 'Sin almacén' else coalesce(nullif(w.name,''),'Almacén') end as warehouse,
        case when l.stocked_quantity is null or l.reserved_quantity is null then null else l.stocked_quantity end as physical,
        case when l.stocked_quantity is null or l.reserved_quantity is null then null else l.reserved_quantity end as reserved,
        case when l.stocked_quantity is null or l.reserved_quantity is null then null else greatest(0,l.stocked_quantity-l.reserved_quantity) end as available
      from own_items i left join own_levels l on l.inventory_item_id=i.id
      left join own_warehouses w on w.id=l.location_id
    ), classified as (
      select stocks.*,
        case when available is null then 'unknown' when available<=0 then 'empty' when available<=2 then 'low' else 'available' end as state
      from stocks
    ), warehouse_filtered as (
      select * from classified where (:warehouse='' or warehouse=:warehouse)
    ), selected as (
      select * from warehouse_filtered where (:stock='all' or state=:stock)
    )`;
  const invalid = `${cte}
    select
      (select count(*) from (select inventory_item_id from own_item_links group by inventory_item_id having count(*)>1) duplicate_item) as duplicate_items,
      (select count(*) from (select stock_location_id from own_warehouse_links group by stock_location_id having count(*)>1) duplicate_warehouse) as duplicate_warehouses,
      (select count(*) from own_item_links l where not exists(select 1 from own_items i where i.id=l.inventory_item_id)) as dangling_items,
      (select count(*) from own_warehouse_links l where not exists(select 1 from own_warehouses w where w.id=l.stock_location_id)) as dangling_warehouses,
      (select count(*) from (select inventory_item_id,location_id from own_levels group by inventory_item_id,location_id having count(*)>1) duplicate_level) as duplicate_levels,
      (select count(*) from own_levels where stocked_quantity is null or reserved_quantity is null or stocked_quantity<0 or reserved_quantity<0 or stocked_quantity::text in ('NaN','Infinity','-Infinity') or reserved_quantity::text in ('NaN','Infinity','-Infinity')) as invalid_quantities`;
  const totals = `${cte}
    select count(*) as records, coalesce(sum(physical),0) as physical, coalesce(sum(reserved),0) as reserved,
      coalesce(sum(available),0) as available, count(*) filter(where available is null) as unknown,
      count(*) filter(where location_id is null) as missing_warehouse
    from selected`;
  const states = `${cte}
    select state,count(*) as records from warehouse_filtered group by state`;
  const facets = `${cte}
    select warehouse,count(*) as records from classified where (:stock='all' or state=:stock) group by warehouse order by records desc, warehouse`;
  const page = `${cte}
    select item_id,sku,location_id,warehouse,physical,reserved,available,state from selected
    order by item_id,location_id nulls last limit :limit offset :offset`;
  return { invalid, totals, states, facets, page };
}

const nonnegative = (v: unknown) => {
  if (typeof v !== "number" && !(typeof v === "string" && v.trim()))
    throw new InventoryProjectionError("invalid-source");
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER)
    throw new InventoryProjectionError("invalid-source");
  return n;
};
const nullable = (v: unknown) => (v === null ? null : nonnegative(v));
const integer = (v: unknown) => {
  const n = nonnegative(v);
  if (!Number.isSafeInteger(n)) throw new InventoryProjectionError("invalid-source");
  return n;
};
const one = (rows: Row[]) => {
  if (rows.length !== 1) throw new InventoryProjectionError("invalid-source");
  return rows[0];
};
const string = (v: unknown) => {
  if (typeof v !== "string") throw new InventoryProjectionError("invalid-source");
  return v;
};

export function sanitizeStockExplain(rows: Row[]) {
  let raw = one(rows)["QUERY PLAN"];
  if (typeof raw === "string") raw = JSON.parse(raw);
  if (!Array.isArray(raw) || raw.length !== 1 || !raw[0] || typeof raw[0] !== "object")
    throw new InventoryProjectionError("invalid-source");
  const root = raw[0] as Row;
  const nodes: {
    type: string;
    relation?: string;
    estimatedRows?: number;
    actualRows?: number;
    loops?: number;
    sharedHit?: number;
    sharedRead?: number;
  }[] = [];
  const optionalNumber = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object" || Array.isArray(node))
      throw new InventoryProjectionError("invalid-source");
    const n = node as Row,
      type = string(n["Node Type"]);
    if (!/^[A-Za-z][A-Za-z _-]{0,80}$/.test(type))
      throw new InventoryProjectionError("invalid-source");
    const relation =
      typeof n["Relation Name"] === "string" && allowed.has(n["Relation Name"])
        ? n["Relation Name"]
        : undefined;
    nodes.push({
      type,
      relation,
      estimatedRows: optionalNumber(n["Plan Rows"]),
      actualRows: optionalNumber(n["Actual Rows"]),
      loops: optionalNumber(n["Actual Loops"]),
      sharedHit: optionalNumber(n["Shared Hit Blocks"]),
      sharedRead: optionalNumber(n["Shared Read Blocks"]),
    });
    if (Array.isArray(n.Plans)) for (const child of n.Plans) visit(child);
  };
  visit(root.Plan);
  return {
    planningMs: optionalNumber(root["Planning Time"]),
    executionMs: optionalNumber(root["Execution Time"]),
    nodes,
  };
}

async function describeStockSchema(trx: StockSql, schema: Schema, columns: Row[]) {
  const names = [schema.itemsLink, schema.warehousesLink, ...staticTables];
  const bindings = Object.fromEntries(names.map((name, i) => ["n" + i, name]));
  const parameters = names.map((_, i) => ":n" + i).join(",");
  const { rows: indexes } = await trx.raw(
    `select t.relname as table_name,i.relname as index_name,am.amname as method,
    x.indisunique as unique_index,x.indisvalid as valid,
    array(select pg_get_indexdef(x.indexrelid,k,true) from generate_series(1,x.indnkeyatts::int) k) as keys
    from pg_index x join pg_class t on t.oid=x.indrelid join pg_class i on i.oid=x.indexrelid
    join pg_namespace n on n.oid=t.relnamespace join pg_am am on am.oid=i.relam
    where n.nspname='public' and t.relname in (${parameters}) order by t.relname,i.relname`,
    bindings,
  );
  return {
    columns: columns
      .filter((row) => typeof row.table_name === "string" && names.includes(row.table_name))
      .map((row) => ({
        table: string(row.table_name),
        column: string(row.column_name),
        type: string(row.data_type),
      })),
    indexes: indexes.map((row) => ({
      table: string(row.table_name),
      index: string(row.index_name),
      method: string(row.method),
      unique: row.unique_index === true,
      valid: row.valid === true,
      keys: Array.isArray(row.keys)
        ? row.keys.map((key) =>
            typeof key === "string" && /^"?[a-z_][a-z0-9_]*"?$/i.test(key) ? key : "[expression]",
          )
        : [],
    })),
  };
}

export async function readSqlStock(
  context: StockContext,
  membership: StockMembershipPort,
  db: StockDatabase,
  query: StockSqlQuery,
  explain = false,
) {
  const { actorId, sellerId, sellerMemberId } = context;
  if (context.actorType !== "member" || !actorId || !sellerId || !sellerMemberId)
    throw new InventoryProjectionError("unauthorized");
  if (
    context.permissionsEnforced !== true ||
    !inventoryRights.includes(context.permissions?.inventory_items ?? "")
  )
    throw new InventoryProjectionError("forbidden");
  validateQuery(query);
  const members = await membership({ id: sellerMemberId, seller_id: sellerId, member_id: actorId });
  if (
    members.length !== 1 ||
    members[0].id !== sellerMemberId ||
    members[0].seller_id !== sellerId ||
    members[0].member_id !== actorId
  )
    throw new InventoryProjectionError("forbidden");
  return db.transaction(async (trx) => {
    await trx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await trx.raw("SET LOCAL statement_timeout = '10000ms'");
    // Discover known names plus candidate link tables for diagnostics; unknown names never enter SQL identifiers.
    const tableBindings = Object.fromEntries(tables.map((table, i) => ["t" + i, table]));
    const tableParams = tables.map((_, i) => ":t" + i).join(",");
    const { rows: columns } = await trx.raw(
      `select table_name,column_name,data_type from information_schema.columns
      where table_schema='public' and (table_name in (${tableParams}) or table_name in (
        select table_name from information_schema.columns where table_schema='public'
        group by table_name having bool_or(column_name='seller_id') and (bool_or(column_name='inventory_item_id') or bool_or(column_name='stock_location_id'))
      )) order by table_name,ordinal_position`,
      tableBindings,
    );
    let schema: Schema;
    try {
      schema = discoverStockSchema(columns);
    } catch (error) {
      if (!(error instanceof InventoryProjectionError)) throw error;
      const candidates = [
        ...new Set(
          columns.flatMap((row) =>
            typeof row.table_name === "string" && /^[a-z_][a-z0-9_]{0,100}$/.test(row.table_name)
              ? [row.table_name]
              : [],
          ),
        ),
      ];
      // No query using any unverified candidate table; expose schema names only for diagnosis.
      return {
        complete: false as const,
        partialReason: "unverified-schema",
        schema: null,
        schemaCandidates: candidates,
        totals: null,
        rows: [],
      };
    }
    const sql = scopedStockSql(schema);
    const bindings = {
      seller: sellerId,
      warehouse: query.warehouse ?? "",
      stock: query.stock,
      offset: query.offset,
      limit: query.limit,
    };
    const invalid = one((await trx.raw(sql.invalid, bindings)).rows);
    const issues = Object.fromEntries(
      [
        "duplicate_items",
        "duplicate_warehouses",
        "dangling_items",
        "dangling_warehouses",
        "duplicate_levels",
        "invalid_quantities",
      ].map((key) => [key, integer(invalid[key])]),
    );
    if (Object.values(issues).some((n) => n > 0))
      return {
        complete: false as const,
        partialReason: "inconsistent-source",
        issues,
        schema,
        totals: null,
        rows: [],
      };
    const summary = one((await trx.raw(sql.totals, bindings)).rows);
    const matchedRecords = integer(summary.records);
    const totals = {
      physical: nonnegative(summary.physical),
      reserved: nonnegative(summary.reserved),
      available: nonnegative(summary.available),
      unknown: integer(summary.unknown),
      missingWarehouse: integer(summary.missing_warehouse),
      products: 0,
    };
    const stockCounts = { all: 0, empty: 0, low: 0, available: 0, unknown: 0 };
    const seenStates = new Set<string>();
    for (const row of (await trx.raw(sql.states, bindings)).rows) {
      const state = string(row.state);
      if (state === "all" || !possibleStock.includes(state) || seenStates.has(state))
        throw new InventoryProjectionError("invalid-source");
      seenStates.add(state);
      const count = integer(row.records);
      stockCounts[state as keyof typeof stockCounts] = count;
      stockCounts.all += count;
    }
    const expected = query.stock === "all" ? stockCounts.all : stockCounts[query.stock];
    if (expected !== matchedRecords) throw new InventoryProjectionError("invalid-source");
    const facets = (await trx.raw(sql.facets, bindings)).rows.map((row) => ({
      value: string(row.warehouse),
      count: integer(row.records),
    }));
    // Match the existing domain facets order and keep a selected absent warehouse.
    if (query.warehouse && !facets.some((f) => f.value === query.warehouse))
      facets.push({ value: query.warehouse, count: 0 });
    facets.sort(
      (a, b) => b.count - a.count || a.value.localeCompare(b.value, "es", { numeric: true }),
    );
    const rows = (await trx.raw(sql.page, bindings)).rows.map((row) => {
      const locationId = row.location_id === null ? undefined : string(row.location_id);
      const physical = nullable(row.physical),
        reserved = nullable(row.reserved),
        available = nullable(row.available);
      const state =
        available === null
          ? "unknown"
          : available === 0
            ? "empty"
            : available <= 2
              ? "low"
              : "available";
      if (
        row.state !== state ||
        (physical === null) !== (reserved === null) ||
        (physical === null) !== (available === null) ||
        (physical !== null && available !== Math.max(0, physical - (reserved ?? 0)))
      )
        throw new InventoryProjectionError("invalid-source");
      return {
        inventoryItemId: string(row.item_id),
        sku: row.sku === null ? "" : string(row.sku),
        locationId,
        warehouse: string(row.warehouse),
        physical,
        reserved,
        available,
        state,
        quality: physical !== null ? "Con cantidad" : locationId ? "Sin cantidad" : "Sin almacén",
      };
    });
    if (rows.length !== Math.min(query.limit, Math.max(0, matchedRecords - query.offset)))
      throw new InventoryProjectionError("invalid-source");
    const schemaEvidence = explain ? await describeStockSchema(trx, schema, columns) : undefined;
    const plan = explain
      ? sanitizeStockExplain(
          (await trx.raw("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql.page, bindings)).rows,
        )
      : undefined;
    return {
      complete: true as const,
      schema,
      totals,
      matchedRecords,
      stockCounts,
      facets,
      rows,
      nextOffset: query.offset + query.limit < matchedRecords ? query.offset + query.limit : null,
      ...(plan ? { plan } : {}),
      ...(schemaEvidence ? { schemaEvidence } : {}),
    };
  });
}
