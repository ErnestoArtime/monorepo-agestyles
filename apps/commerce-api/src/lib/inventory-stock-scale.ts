/** AG-347 experimental scale query construction; not a route. Only use temp clones. */
import { scopedStockSql } from "./inventory-sql-stock";

const schema = {
  itemsLink: "inventory_inventory_item_seller_seller",
  warehousesLink: "stock_location_stock_location_seller_seller",
};
export const STOCK_SCALE_TABLES = [
  schema.itemsLink,
  schema.warehousesLink,
  "inventory_item",
  "inventory_level",
  "stock_location",
] as const;

export function tempStockScaleSql() {
  const native = scopedStockSql(schema);
  const statements = Object.fromEntries(
    Object.entries(native).map(([name, original]) => {
      let sql = original;
      for (const table of STOCK_SCALE_TABLES) {
        sql = sql.replaceAll(`"public"."${table}"`, `pg_temp."${table}"`);
        sql = sql.replaceAll(`public.${table}`, `pg_temp."${table}"`);
      }
      if (/\bpublic\b/.test(sql) || !sql.includes("pg_temp."))
        throw new Error("Unscoped benchmark SQL");
      // Keep integrity checks over the whole seller. Search only the stock rows
      // after authorized item/location relations, before all facets/counts/page.
      const anchor = "left join own_warehouses w on w.id=l.location_id";
      if (sql.split(anchor).length !== 2) throw new Error("Stock CTE changed");
      sql = sql.replace(anchor, anchor + "\n      where (:sku='' or i.sku=:sku)");
      return [name, sql];
    }),
  ) as ReturnType<typeof scopedStockSql>;
  const marker = "\n    select\n";
  const end = statements.invalid.indexOf(marker);
  if (end < 0) throw new Error("Inventory CTE anchor changed");
  const cte = statements.invalid.slice(0, end);
  const specs = [
    ["invalid", ""],
    ["totals", ""],
    ["states", " order by r.state"],
    ["facets", " order by r.records desc, r.warehouse"],
    ["page", " order by r.item_id, r.location_id nulls last"],
  ] as const;
  const pieces = specs.map(([key, order]) => {
    const sql = statements[key];
    if (!sql.startsWith(cte + "\n    select")) throw new Error("Inventory CTE drift " + key);
    return `'${key}', (select coalesce(jsonb_agg(to_jsonb(r)${order}), '[]'::jsonb) from (${sql.slice(cte.length)}) r)`;
  });
  const combined = cte + "\n    select jsonb_build_object(" + pieces.join(",\n") + ") as result";
  return { statements, combined };
}

export type ScaleQuery = {
  seller: "scale-a" | "scale-b";
  stock: "all" | "empty" | "low" | "available" | "unknown";
  warehouse: string;
  sku: string;
  offset: number;
  limit: number;
};
type Fact = {
  item_id: string;
  sku: string;
  location_id: string | null;
  warehouse: string;
  physical: number | null;
  reserved: number | null;
  available: number | null;
  state: "empty" | "low" | "available" | "unknown";
};
export function syntheticStockFacts(productCount: number, seller: ScaleQuery["seller"]): Fact[] {
  if (![300, 1000, 10000].includes(productCount)) throw new Error("Invalid scale");
  const items = productCount * 6;
  const out: Fact[] = [];
  for (let n = 1; n <= items; n++) {
    const id = seller + "-i-" + String(n).padStart(6, "0");
    const sku = seller + "-sku-" + String(n).padStart(6, "0");
    if (n % 10 === 0) {
      out.push({
        item_id: id,
        sku,
        location_id: null,
        warehouse: "Sin almacén",
        physical: null,
        reserved: null,
        available: null,
        state: "unknown",
      });
      continue;
    }
    const physical = n % 7;
    const reserved = Math.min(physical, n % 3);
    const add = (w: 1 | 2, qty: number, held: number) => {
      const available = Math.max(0, qty - held);
      out.push({
        item_id: id,
        sku,
        location_id: seller + "-w-" + w,
        warehouse: seller + " warehouse " + w,
        physical: qty,
        reserved: held,
        available,
        state: available === 0 ? "empty" : available <= 2 ? "low" : "available",
      });
    };
    add(1, physical, reserved);
    if (n % 5 === 0) add(2, 3, 1);
  }
  return out;
}

export function expectedStock(facts: Fact[], q: ScaleQuery) {
  const classified = facts.filter((r) => !q.sku || r.sku === q.sku);
  const wf = classified.filter((r) => !q.warehouse || r.warehouse === q.warehouse);
  const selected = wf.filter((r) => q.stock === "all" || r.state === q.stock);
  const fs = classified.filter((r) => q.stock === "all" || r.state === q.stock);
  const tally = (rows: Fact[], key: "warehouse" | "state") => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r[key], (counts.get(r[key]) ?? 0) + 1);
    return [...counts].map(([name, records]) => ({ [key]: name, records }));
  };
  return {
    invalid: [
      {
        duplicate_items: 0,
        duplicate_warehouses: 0,
        dangling_items: 0,
        dangling_warehouses: 0,
        duplicate_levels: 0,
        invalid_quantities: 0,
      },
    ],
    totals: [
      {
        records: selected.length,
        physical: selected.reduce((s, r) => s + (r.physical ?? 0), 0),
        reserved: selected.reduce((s, r) => s + (r.reserved ?? 0), 0),
        available: selected.reduce((s, r) => s + (r.available ?? 0), 0),
        unknown: selected.filter((r) => r.available === null).length,
        missing_warehouse: selected.filter((r) => r.location_id === null).length,
      },
    ],
    states: tally(wf, "state").sort((a, b) => String(a.state).localeCompare(String(b.state))),
    facets: tally(fs, "warehouse").sort(
      (a, b) => b.records - a.records || String(a.warehouse).localeCompare(String(b.warehouse)),
    ),
    page: selected.slice(q.offset, q.offset + q.limit),
  };
}
