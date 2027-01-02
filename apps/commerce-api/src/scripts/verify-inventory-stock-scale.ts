/** AG-347: disposable scale probe; optional only, no production route. */
import assert from "node:assert/strict";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  discoverStockSchema,
  sanitizeStockExplain,
  type StockDatabase,
  type StockSql,
} from "../lib/inventory-sql-stock";
import {
  STOCK_SCALE_TABLES,
  expectedStock,
  syntheticStockFacts,
  tempStockScaleSql,
  type ScaleQuery,
} from "../lib/inventory-stock-scale";

const t = (table: (typeof STOCK_SCALE_TABLES)[number]) => 'pg_temp."' + table + '"';
const round = (n: number) => Math.round(n * 100) / 100;
const keys = ["invalid", "totals", "states", "facets", "page"] as const;
const now = () => performance.now();
function scaleExplain(rows: Record<string, unknown>[]) {
  const sanitized = sanitizeStockExplain(rows);
  let raw = rows[0]["QUERY PLAN"];
  if (typeof raw === "string") raw = JSON.parse(raw);
  assert(Array.isArray(raw) && raw.length === 1 && raw[0] && typeof raw[0] === "object");
  const plan = raw[0].Plan as Record<string, unknown>;
  const keys = [
    "Local Hit Blocks",
    "Local Read Blocks",
    "Local Written Blocks",
    "Temp Read Blocks",
    "Temp Written Blocks",
  ];
  const blocks = Object.fromEntries(
    keys.map((key) => [key, typeof plan[key] === "number" ? plan[key] : null]),
  );
  return { ...sanitized, blocks };
}
const countKeys = new Set([
  "records",
  "physical",
  "reserved",
  "available",
  "unknown",
  "missing_warehouse",
  "duplicate_items",
  "duplicate_warehouses",
  "dangling_items",
  "dangling_warehouses",
  "duplicate_levels",
  "invalid_quantities",
]);
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, countKeys.has(k) && obj[k] !== null ? Number(obj[k]) : normalize(obj[k])]),
    );
  }
  return value;
}
function canonical(v: Record<string, unknown[]>) {
  const r = { ...v };
  r.states = [...r.states].sort((a, b) =>
    String((a as { state: string }).state).localeCompare(String((b as { state: string }).state)),
  );
  r.facets = [...r.facets].sort((a, b) => {
    const x = a as { records: number; warehouse: string },
      y = b as { records: number; warehouse: string };
    return Number(y.records) - Number(x.records) || x.warehouse.localeCompare(y.warehouse);
  });
  return normalize(r);
}
async function setup(tx: StockSql, productCount: number) {
  const { rows: columns } =
    await tx.raw(`select table_name,column_name,data_type from information_schema.columns
 where table_schema='public' and table_name in ('inventory_item','inventory_level','stock_location','inventory_inventory_item_seller_seller','stock_location_stock_location_seller_seller','seller_seller_inventory_inventory_item','seller_seller_stock_location_stock_location')`);
  assert.deepEqual(discoverStockSchema(columns), {
    itemsLink: "inventory_inventory_item_seller_seller",
    warehousesLink: "stock_location_stock_location_seller_seller",
  });
  await tx.raw("SET LOCAL statement_timeout = '15000ms'");
  for (const table of STOCK_SCALE_TABLES) {
    await tx.raw(
      `CREATE TEMP TABLE "${table}" (LIKE public."${table}" INCLUDING ALL) ON COMMIT DROP`,
    );
    // Confirm same counts of valid indexes inherited, excluding expression identity names.
    const { rows } = await tx.raw(
      `select
    (select count(*) from pg_index where indrelid=to_regclass(:original) and indisvalid) as original,
    (select count(*) from pg_index where indrelid=to_regclass(:clone) and indisvalid) as clone`,
      { original: "public." + table, clone: "pg_temp." + table },
    );
    assert.equal(Number(rows[0].original), Number(rows[0].clone));
    assert(Number(rows[0].original) > 0);
  }
  const bindings = { n: productCount * 6 };
  const grid = `select seller,g,lpad(g::text,6,'0') as suffix from (values ('scale-a'),('scale-b')) ss(seller) cross join generate_series(1,:n::int) g`;
  await tx.raw(
    `insert into ${t("stock_location")}(id,name,created_at,updated_at) select seller||'-w-'||w,seller||' warehouse '||w,now(),now() from (values ('scale-a'),('scale-b')) ss(seller) cross join generate_series(1,2) w`,
  );
  await tx.raw(
    `insert into ${t("stock_location_stock_location_seller_seller")}(id,stock_location_id,seller_id,created_at,updated_at) select id||'-link',id,split_part(id,'-w-',1),now(),now() from ${t("stock_location")}`,
  );
  await tx.raw(
    `insert into ${t("inventory_item")}(id,sku,title,requires_shipping,created_at,updated_at) select seller||'-i-'||suffix,seller||'-sku-'||suffix,'synthetic stock item',true,now(),now() from (${grid}) s`,
    bindings,
  );
  await tx.raw(
    `insert into ${t("inventory_inventory_item_seller_seller")}(id,inventory_item_id,seller_id,created_at,updated_at) select id||'-link',id,split_part(id,'-i-',1),now(),now() from ${t("inventory_item")}`,
  );
  const facts = `select seller||'-i-'||suffix as item,seller||'-w-1' as loc,g%7 as qty,least(g%7,g%3) as held,false as deleted from (${grid}) s where g%10<>0
 union all select seller||'-i-'||suffix,seller||'-w-2',3,1,false from (${grid}) s where g%5=0 and g%10<>0
 union all select seller||'-i-'||suffix,(case when seller='scale-a' then 'scale-b' else 'scale-a' end)||'-w-1',999,0,false from (${grid}) s where g%11=0
 union all select seller||'-i-'||suffix,seller||'-w-2',999,0,true from (${grid}) s where g%13=0 and g%5<>0`;
  await tx.raw(
    `insert into ${t("inventory_level")}(id,inventory_item_id,location_id,stocked_quantity,reserved_quantity,incoming_quantity,raw_stocked_quantity,raw_reserved_quantity,raw_incoming_quantity,created_at,updated_at,deleted_at)
 select item||'-'||loc,item,loc,qty,held,0,jsonb_build_object('value',qty::text,'precision',20),jsonb_build_object('value',held::text,'precision',20),'{"value":"0","precision":20}'::jsonb,now(),now(),case when deleted then now() else null end from (${facts}) f`,
    bindings,
  );
  for (const table of STOCK_SCALE_TABLES) await tx.raw(`ANALYZE ${t(table)}`);
}
export async function runScale(tx: StockSql, products: number) {
  await setup(tx, products);
  const { statements, combined } = tempStockScaleSql();
  const a = syntheticStockFacts(products, "scale-a"),
    b = syntheticStockFacts(products, "scale-b");
  const scenarios: { name: string; q: ScaleQuery }[] = [
    {
      name: "all-a",
      q: { seller: "scale-a", stock: "all", warehouse: "", sku: "", offset: 0, limit: 40 },
    },
    {
      name: "all-b-page2",
      q: { seller: "scale-b", stock: "all", warehouse: "", sku: "", offset: 40, limit: 40 },
    },
    {
      name: "stock-empty",
      q: {
        seller: "scale-a",
        stock: "empty",
        warehouse: "scale-a warehouse 1",
        sku: "",
        offset: 0,
        limit: 40,
      },
    },
    {
      name: "unknown",
      q: { seller: "scale-b", stock: "unknown", warehouse: "", sku: "", offset: 0, limit: 40 },
    },
    {
      name: "exact-sku",
      q: {
        seller: "scale-a",
        stock: "all",
        warehouse: "",
        sku: "scale-a-sku-000005",
        offset: 0,
        limit: 40,
      },
    },
    {
      name: "foreign-sku",
      q: {
        seller: "scale-a",
        stock: "all",
        warehouse: "",
        sku: "scale-b-sku-000005",
        offset: 0,
        limit: 40,
      },
    },
  ];
  const result: {
    name: string;
    matchedRecords: number;
    oldRequests: number;
    newRequests: number;
    samples: { oldMs: number; newMs: number }[];
    oldPagePlan: ReturnType<typeof scaleExplain>;
    combinedPlan: ReturnType<typeof scaleExplain>;
  }[] = [];
  for (const { name, q } of scenarios) {
    const expected = canonical(expectedStock(q.seller === "scale-a" ? a : b, q));
    const bindings = { ...q };
    const before = async () => {
      const out: Record<string, unknown[]> = {};
      for (const key of keys) out[key] = (await tx.raw(statements[key], bindings)).rows;
      return out;
    };
    const after = async () => {
      const { rows } = await tx.raw(combined, bindings);
      assert.equal(rows.length, 1);
      return rows[0].result as Record<string, unknown[]>;
    };
    assert.deepEqual(canonical(await before()), expected, name + " baseline");
    assert.deepEqual(canonical(await after()), expected, name + " combined");
    const samples: { oldMs: number; newMs: number }[] = [];
    for (let i = 0; i < 3; i++) {
      let oldMs = 0,
        newMs = 0;
      const old = async () => {
        const t = now(),
          r = await before();
        oldMs = round(now() - t);
        assert.deepEqual(canonical(r), expected);
      };
      const next = async () => {
        const t = now(),
          r = await after();
        newMs = round(now() - t);
        assert.deepEqual(canonical(r), expected);
      };
      if (i % 2 === 0) {
        await old();
        await next();
      } else {
        await next();
        await old();
      }
      samples.push({ oldMs, newMs });
    }
    const plan = async (sql: string) =>
      scaleExplain((await tx.raw("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql, bindings)).rows);
    result.push({
      name,
      matchedRecords: expectedStock(q.seller === "scale-a" ? a : b, q).totals[0].records,
      oldRequests: 5,
      newRequests: 1,
      samples,
      oldPagePlan: await plan(statements.page),
      combinedPlan: await plan(combined),
    });
  }
  return result;
}

export default async function verifyInventoryStockScale({ container }: ExecArgs) {
  if (process.env.AGESTYLES_INVENTORY_SQL_SCALE_PROBE !== "true") return;
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const dbUrl = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(dbUrl.hostname, "127.0.0.1");
  assert.equal(dbUrl.port, "15472");
  assert.equal(dbUrl.pathname, "/agestyles_mercur_lab");
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as StockDatabase;
  const samples: {
    productsPerSeller: number;
    itemsPerSeller: number;
    totalSyntheticItems: number;
    reports: Awaited<ReturnType<typeof runScale>>;
  }[] = [];
  for (const products of [300, 1000, 10000]) {
    // All setup writes only pg_temp, and ON COMMIT DROP / rollback clean every relation.
    // Measured statements SELECT/EXPLAIN only; no production table data copied.
    const reports = await db.transaction((tx) => runScale(tx, products));
    samples.push({
      productsPerSeller: products,
      itemsPerSeller: products * 6,
      totalSyntheticItems: products * 12,
      reports,
    });
  }
  console.log(
    "AGESTYLES_STOCK_SCALE_EVIDENCE " +
      JSON.stringify({
        samples,
        scope:
          "temp-cloned exact schema / index counts, synthetic rows, query parity; no HTTP or product/offer/Excel",
        cleanup: "ON COMMIT DROP on all relations",
      }),
  );
}
