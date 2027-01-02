/** AG356 disposable compact SQL scale, synthetic subset with typed columns and realistic indexes. */
import assert from "node:assert/strict";
import type { StockDatabase, StockSql, StockContext } from "./inventory-sql-stock";
import {
  compactInventorySql,
  decodeCompactInventory,
  projectCompactInventory,
} from "./inventory-compact-probe";
import type { InventoryPageQuery } from "./inventory-page-rules";
const shapes = {
  inventory_item: "id,sku,deleted_at",
  inventory_inventory_item_seller_seller: "inventory_item_id,seller_id,deleted_at",
  stock_location: "id,name,deleted_at",
  stock_location_stock_location_seller_seller: "stock_location_id,seller_id,deleted_at",
  inventory_level: "inventory_item_id,location_id,stocked_quantity,reserved_quantity,deleted_at",
  offer: "id,seller_id,product_id,variant_id,sku,deleted_at",
  offer_inventory_item: "offer_id,inventory_item_id,required_quantity,deleted_at",
  product_variant: "id,product_id,title,sku,deleted_at",
  product_variant_inventory_item: "variant_id,inventory_item_id,deleted_at",
  product: "id,title,status::text as status,deleted_at,thumbnail",
  product_seller: "product_id,seller_id,deleted_at",
  product_change_action: "product_id,product_change_id,action,deleted_at",
  product_change: "id,created_by,deleted_at",
  price: "id,amount,currency_code,min_quantity,max_quantity,deleted_at",
  price_rule: "id,price_id,attribute,value,deleted_at",
  offer_offer_pricing_price: "offer_id,price_id,deleted_at",
  product_attribute: "id,name,deleted_at",
  product_attribute_value: "id,attribute_id,name,deleted_at",
  product_attribute_value_link: "product_id,product_attribute_value_id,deleted_at",
  product_category: "id,name,deleted_at",
  product_category_product: "product_id,product_category_id",
  agestyles_inventory_movement: "seller_id,inventory_item_id,location_id,created_at,deleted_at",
} as const;
type Table = keyof typeof shapes;
const t = (name: Table) => 'pg_temp."' + name + '"';
const indexes: Partial<Record<Table, string[][]>> = {
  inventory_item: [["id"]],
  inventory_inventory_item_seller_seller: [["seller_id"], ["inventory_item_id"]],
  stock_location: [["id"]],
  stock_location_stock_location_seller_seller: [["seller_id"], ["stock_location_id"]],
  inventory_level: [["inventory_item_id"], ["location_id"], ["inventory_item_id", "location_id"]],
  offer: [["id"], ["seller_id"], ["variant_id"]],
  offer_inventory_item: [["offer_id"], ["inventory_item_id"]],
  product_variant: [["id"], ["product_id"]],
  product_variant_inventory_item: [["variant_id"], ["inventory_item_id"]],
  product: [["id"]],
  product_seller: [["product_id", "seller_id"]],
  product_change_action: [["product_id"], ["product_change_id"]],
  product_change: [["id"]],
  price: [["id"]],
  price_rule: [["price_id"]],
  offer_offer_pricing_price: [["offer_id"], ["price_id"]],
  product_attribute: [["id"]],
  product_attribute_value: [["id"]],
  product_attribute_value_link: [["product_id"]],
  product_category: [["id"]],
  product_category_product: [["product_id"]],
  agestyles_inventory_movement: [["seller_id", "inventory_item_id", "location_id", "created_at"]],
};
async function setup(tx: StockSql, n: number) {
  await tx.raw("SET LOCAL statement_timeout = '15000ms'");
  await tx.raw("SET LOCAL jit=off");
  for (const [table, cols] of Object.entries(shapes)) {
    await tx.raw(
      `create temp table "${table}" on commit drop as select ${cols} from public."${table}" with no data`,
    );
    for (const keys of indexes[table as Table] ?? [])
      await tx.raw(`create index on ${t(table as Table)}(${keys.join(",")})`);
  }
  const grid = `select seller,p,v,seller||'-p-'||lpad(p::text,5,'0') as pid,seller||'-i-'||lpad(p::text,5,'0')||'-'||v as iid,seller||'-v-'||lpad(p::text,5,'0')||'-'||v as vid,seller||'-sku-'||lpad(p::text,5,'0')||'-'||v as sku from (values ('scale-a'),('scale-b')) ss(seller) cross join generate_series(1,:n::int)p cross join generate_series(1,6)v`;
  const bind = { n };
  await tx.raw(`insert into ${t("inventory_item")} select iid,sku,null from (${grid}) g`, bind);
  await tx.raw(
    `insert into ${t("inventory_inventory_item_seller_seller")} select iid,seller,null from (${grid}) g`,
    bind,
  );
  await tx.raw(
    `insert into ${t("stock_location")} values ('scale-a-w','Almacén A',null),('scale-b-w','Almacén B',null)`,
  );
  await tx.raw(
    `insert into ${t("stock_location_stock_location_seller_seller")} values ('scale-a-w','scale-a',null),('scale-b-w','scale-b',null)`,
  );
  await tx.raw(
    `insert into ${t("inventory_level")} select iid,seller||'-w',(p+v)%7,least((p+v)%7,v%3),null from (${grid})g where p%10<>0 or v%2=0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("inventory_level")} select iid,(case when seller='scale-a' then 'scale-b' else 'scale-a' end)||'-w',999,0,null from (${grid})g where p%13=0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("product")} select pid,'Camiseta '||p,case when p%10=0 then 'draft' else 'published' end,null,null from (${grid})g where v=1`,
    bind,
  );
  await tx.raw(
    `insert into ${t("product_seller")} select pid,seller,null from (${grid})g where v=1 and p%10=0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("product_variant")} select vid,pid,case when v%2=0 then 'M / Azul' else 'L / Rojo' end,sku,null from (${grid})g`,
    bind,
  );
  await tx.raw(
    `insert into ${t("product_variant_inventory_item")} select vid,iid,null from (${grid})g where p%10=0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("offer")} select 'o-'||iid,seller,pid,vid,sku,null from (${grid})g where p%10<>0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("offer_inventory_item")} select 'o-'||iid,iid,1,null from (${grid})g where p%10<>0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("price")} select 'price-'||iid,40,'usd',null,null,null from (${grid})g where p%10<>0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("price_rule")} select 'rule-'||iid,'price-'||iid,'offer_id','o-'||iid,null from (${grid})g where p%10<>0`,
    bind,
  );
  await tx.raw(
    `insert into ${t("offer_offer_pricing_price")} select 'o-'||iid,'price-'||iid,null from (${grid})g where p%10<>0`,
    bind,
  );
  await tx.raw(`insert into ${t("product_attribute")} values('brand','Marca',null)`);
  await tx.raw(
    `insert into ${t("product_attribute_value")} values('brand-value','brand','Laboratorio',null)`,
  );
  await tx.raw(
    `insert into ${t("product_attribute_value_link")} select pid,'brand-value',null from (${grid})g where v=1`,
    bind,
  );
  await tx.raw(`insert into ${t("product_category")} values('category','Ropa',null)`);
  await tx.raw(
    `insert into ${t("product_category_product")} select pid,'category' from (${grid})g where v=1`,
    bind,
  );
  await tx.raw(
    `insert into ${t("agestyles_inventory_movement")} select seller,iid,seller||'-w',now()-interval '1 day',null from (${grid})g where p%7=0 and (p%10<>0 or v%2=0)`,
    bind,
  );
  for (const table of Object.keys(shapes)) await tx.raw("analyze " + t(table as Table));
}
export async function runInventoryCompactScale(
  db: StockDatabase,
  sizes: readonly number[] = [300, 1000],
) {
  if (!sizes.length || sizes.some((n) => n !== 300 && n !== 1000)) throw Error("Unsupported scale");
  const reports: unknown[] = [];
  for (const n of sizes) {
    const report = await db.transaction(async (tx) => {
      await setup(tx, n);
      const ctx: StockContext = {
        actorType: "member",
        actorId: "fixture",
        sellerId: "scale-a",
        sellerMemberId: "fixture",
        permissionsEnforced: true,
        permissions: { inventory_items: "view", products: "view", offers: "view" },
      };
      const sql = compactInventorySql(true, true, true).replaceAll("public.", "pg_temp.");
      assert(!sql.includes("public."));
      const bindings = {
        seller: "scale-a",
        from: new Date(Date.now() - 30 * 86400000).toISOString(),
        to: new Date().toISOString(),
      };
      const q: InventoryPageQuery = {
        q: "",
        filters: {},
        stock: "all",
        facet: "size",
        breakdown: "warehouse",
        offset: 0,
        limit: 40,
      };
      const objectSql = compactInventorySql(true, true, true, "object").replaceAll(
        "public.",
        "pg_temp.",
      );
      const objectWire = (await tx.raw(objectSql, bindings)).rows[0].result;
      const objectBytes = Buffer.byteLength(JSON.stringify(objectWire));
      const tupleWire = (await tx.raw(sql, bindings)).rows[0].result;
      const objectPage = await projectCompactInventory(
        ctx,
        objectWire as Parameters<typeof projectCompactInventory>[1],
        q,
        true,
      );
      const tuplePage = await projectCompactInventory(
        ctx,
        decodeCompactInventory(tupleWire),
        q,
        true,
      );
      assert.deepEqual(tuplePage, objectPage);
      const cases = [
        { label: "all", q },
        { label: "size", q: { ...q, q: "talla M" } },
        { label: "foreign", q: { ...q, q: "sku scale-b-sku-00001-1" } },
        { label: "exact", q: { ...q, q: "sku scale-a-sku-00001-1" } },
        { label: "page2", q: { ...q, offset: 40 } },
      ];
      let referencePhysical = 0,
        referenceReserved = 0,
        referenceUnknown = 0,
        referenceValue = 0;
      for (let p = 1; p <= n; p++)
        for (let v = 1; v <= 6; v++) {
          if (p % 10 === 0 && v % 2 !== 0) {
            referenceUnknown++;
            continue;
          }
          const stock = (p + v) % 7;
          referencePhysical += stock;
          referenceReserved += Math.min(stock, v % 3);
          if (p % 10 !== 0) referenceValue += stock * 40;
        }
      const samples: Record<string, unknown>[] = [];
      for (const scenario of cases) {
        const times: {
          sqlMs: number;
          projectionMs: number;
          hydrationMs: number;
          exportMs: number;
        }[] = [];
        let report: Record<string, unknown> = {};
        for (let i = 0; i < 3; i++) {
          let begin = performance.now();
          const { rows } = await tx.raw(sql, bindings);
          assert.equal(rows.length, 1);
          const sqlMs = performance.now() - begin;
          const wire = rows[0].result;
          const source = decodeCompactInventory(wire);
          const bytes = Buffer.byteLength(JSON.stringify(wire));
          begin = performance.now();
          const result = await projectCompactInventory(ctx, source, scenario.q, false);
          const projectionMs = performance.now() - begin;
          assert(result.page.complete);
          begin = performance.now();
          const exported = await projectCompactInventory(ctx, source, scenario.q, true);
          const exportMs = performance.now() - begin;
          assert(exported.exportRows && exported.page.complete);
          if (scenario.label === "all" || scenario.label === "page2") {
            assert.equal(result.page.matchedGroups, n);
            assert.equal(result.page.matchedRecords, n * 6);
            assert.equal(exported.exportRows.length, n * 6);
            assert.equal(result.page.totals.physical, referencePhysical);
            assert.equal(result.page.totals.reserved, referenceReserved);
            assert.equal(result.page.totals.unknown, referenceUnknown);
            assert("value" in result.page.totals);
            assert.equal(result.page.totals.value, referenceValue);
          } else
            assert.equal(
              result.page.matchedRecords,
              scenario.label === "size" ? n * 3 : scenario.label === "foreign" ? 0 : 1,
            );
          const ids = [
            ...new Set(
              result.page.groups.flatMap((g) => g.rows.flatMap((r) => (r.name ? [r.name.id] : []))),
            ),
          ];
          assert(ids.length <= 40);
          begin = performance.now();
          if (ids.length) {
            const hydrated = (
              await tx.raw("select id,thumbnail from pg_temp.product where id=any(:ids::text[])", {
                ids,
              })
            ).rows;
            assert.equal(hydrated.length, ids.length);
          }
          const hydrationMs = performance.now() - begin;
          times.push({ sqlMs, projectionMs, hydrationMs, exportMs });
          report = {
            label: scenario.label,
            matched: result.page.matchedRecords,
            groups: result.page.matchedGroups,
            compactBytes: bytes,
            objectBytes,
            pageBytes: Buffer.byteLength(JSON.stringify(result.page)),
            globalExport: exported.exportRows.length,
            hydratedIds: ids.length,
          };
        }
        samples.push({ ...report, times });
      }
      return { n, totalItems: n * 12, results: samples };
    });
    reports.push(report);
    console.log("AGESTYLES_INVENTORY_COMPACT_SCALE " + JSON.stringify(report));
  }
  return reports;
}
