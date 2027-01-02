import assert from "node:assert/strict";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { discoverStockSchema, type StockDatabase } from "../lib/inventory-sql-stock";

/** Disposable-only read of the actual ownership links created by the demo seed.
 * No IDs, SKUs, prices, credentials or SQL result rows are emitted. */
export default async function verifyDemoSeedOfferOwnership({ container }: ExecArgs) {
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.username, "agestyles_lab");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  const connection = container.resolve(
    ContainerRegistrationKeys.PG_CONNECTION,
  ) as unknown as StockDatabase;
  await connection.transaction(async (trx) => {
    await trx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await trx.raw("SET LOCAL statement_timeout = '10000ms'");
    const { rows: columns } = await trx.raw(
      "SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public'",
    );
    const schema = discoverStockSchema(columns);
    const quote = (name: string) => {
      assert(
        [
          "inventory_inventory_item_seller_seller",
          "seller_seller_inventory_inventory_item",
          "stock_location_stock_location_seller_seller",
          "seller_seller_stock_location_stock_location",
        ].includes(name),
      );
      return '"public"."' + name + '"';
    };
    const owner = quote(schema.itemsLink);
    const warehouse = quote(schema.warehousesLink);
    const { rows } = await trx.raw(`
      WITH demo AS (
        SELECT o.id, o.seller_id
        FROM public.offer o
        JOIN public.seller s ON s.id=o.seller_id AND s.deleted_at IS NULL
        WHERE o.deleted_at IS NULL AND o.sku LIKE 'OFFER-%'
        AND s.name IN ('Sole Society','Kickz Corner','Trailhead Outfitters')
      ), counted AS (
        SELECT d.id,d.seller_id,
          (SELECT count(*) FROM public.offer_inventory_item l WHERE l.offer_id=d.id AND l.deleted_at IS NULL) AS links,
          (SELECT count(*) FROM public.offer_inventory_item l
           JOIN public.inventory_item i ON i.id=l.inventory_item_id AND i.deleted_at IS NULL
           WHERE l.offer_id=d.id AND l.deleted_at IS NULL
           AND l.required_quantity=1
           AND (SELECT count(*) FROM ${owner} a WHERE a.inventory_item_id=i.id AND a.deleted_at IS NULL)=1
           AND EXISTS (SELECT 1 FROM ${owner} a WHERE a.inventory_item_id=i.id AND a.deleted_at IS NULL AND a.seller_id=d.seller_id)
           AND (SELECT count(*) FROM public.inventory_level lv WHERE lv.inventory_item_id=i.id AND lv.deleted_at IS NULL)=1
           AND EXISTS (SELECT 1 FROM public.inventory_level lv
             JOIN public.stock_location sl ON sl.id=lv.location_id AND sl.deleted_at IS NULL
             JOIN ${warehouse} w ON w.stock_location_id=sl.id AND w.deleted_at IS NULL AND w.seller_id=d.seller_id
             WHERE lv.inventory_item_id=i.id AND lv.deleted_at IS NULL AND lv.stocked_quantity=1000000
             AND (SELECT count(*) FROM ${warehouse} other WHERE other.stock_location_id=sl.id AND other.deleted_at IS NULL)=1)
          ) AS exact
        FROM demo d
      )
      SELECT count(*) AS offers,count(DISTINCT seller_id) AS sellers,
        count(*) FILTER (WHERE links=1 AND exact=1) AS verified
      FROM counted`);
    assert.equal(rows.length, 1);
    const report = {
      offers: Number(rows[0].offers),
      sellers: Number(rows[0].sellers),
      verified: Number(rows[0].verified),
    };
    assert(Object.values(report).every(Number.isSafeInteger));
    console.info(JSON.stringify({ synthetic: true, demoOfferOwnership: report }));
    assert(report.offers > 0 && report.sellers === 3 && report.verified === report.offers);
  });
}
