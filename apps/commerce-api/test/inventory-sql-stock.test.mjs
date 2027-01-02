import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { discoverStockSchema, scopedStockSql, readSqlStock, sanitizeStockExplain } =
  await import("../src/lib/inventory-sql-stock.ts");
const { levelFact, totals } = await import("../../business-app/lib/inventory-analysis.ts");
const itemLink = "inventory_inventory_item_seller_seller",
  warehouseLink = "stock_location_stock_location_seller_seller";
const columns = Object.entries({
  [itemLink]: ["seller_id", "inventory_item_id", "deleted_at"],
  [warehouseLink]: ["seller_id", "stock_location_id", "deleted_at"],
  inventory_item: ["id", "sku", "deleted_at"],
  inventory_level: [
    "inventory_item_id",
    "location_id",
    "stocked_quantity",
    "reserved_quantity",
    "deleted_at",
  ],
  stock_location: ["id", "name", "deleted_at"],
}).flatMap(([table, names]) =>
  names.map((column) => ({
    table_name: table,
    column_name: column,
    data_type: column.endsWith("_quantity")
      ? "numeric"
      : column === "deleted_at"
        ? "timestamp with time zone"
        : "text",
  })),
);
const ctx = {
  actorType: "member",
  actorId: "member-a",
  sellerId: "seller-a",
  sellerMemberId: "membership-a",
  permissionsEnforced: true,
  permissions: { inventory_items: "view" },
};
const query = { stock: "all", offset: 0, limit: 40 };
const issues = {
  duplicate_items: 0,
  duplicate_warehouses: 0,
  dangling_items: 0,
  dangling_warehouses: 0,
  duplicate_levels: 0,
  invalid_quantities: 0,
};
const data = [
  {
    item_id: "a",
    sku: "SKU-A",
    location_id: "w",
    warehouse: "Centro",
    physical: "0",
    reserved: "0",
    available: "0",
    state: "empty",
  },
  {
    item_id: "b",
    sku: "SKU-B",
    location_id: "w",
    warehouse: "Centro",
    physical: "5",
    reserved: "2",
    available: "3",
    state: "available",
  },
  {
    item_id: "c",
    sku: "SKU-C",
    location_id: null,
    warehouse: "Sin almacén",
    physical: null,
    reserved: null,
    available: null,
    state: "unknown",
  },
];
function fixture({
  badIssue = false,
  badPage = false,
  wrongMembership = false,
  unknownSchema = false,
  filter = false,
  emptyFacet = false,
} = {}) {
  const calls = [];
  const membership = async (f) => {
    calls.push(["membership", f]);
    return [
      {
        id: "membership-a",
        seller_id: wrongMembership ? "seller-b" : "seller-a",
        member_id: "member-a",
      },
    ];
  };
  const db = {
    async transaction(work) {
      calls.push(["transaction"]);
      return work({
        async raw(sql, bindings) {
          calls.push([sql, bindings]);
          if (sql.startsWith("SET TRANSACTION") || sql.startsWith("SET LOCAL")) return { rows: [] };
          if (sql.includes("information_schema.columns"))
            return {
              rows: unknownSchema
                ? columns.filter((c) => c.column_name !== "reserved_quantity")
                : columns,
            };
          if (sql.includes("duplicate_items"))
            return { rows: [{ ...issues, duplicate_items: badIssue ? 1 : 0 }] };
          if (sql.includes("pg_index x"))
            return {
              rows: [
                {
                  table_name: itemLink,
                  index_name: "ix",
                  method: "btree",
                  unique_index: true,
                  valid: true,
                  keys: ["seller_id", "inventory_item_id", "some_fn(secret)"],
                },
              ],
            };
          if (sql.startsWith("EXPLAIN"))
            return {
              rows: [
                {
                  "QUERY PLAN": [
                    {
                      "Planning Time": 0.2,
                      "Execution Time": 0.6,
                      Plan: {
                        "Node Type": "Limit",
                        "Plan Rows": 3,
                        "Actual Rows": 3,
                        Filter: "seller_id='PRIVATE'",
                        "Shared Hit Blocks": 2,
                        Plans: [
                          {
                            "Node Type": "Seq Scan",
                            "Relation Name": "inventory_item",
                            "Actual Rows": 3,
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            };
          if (sql.includes("count(*) filter(where available is null)")) {
            if (filter)
              return {
                rows: [
                  {
                    records: 1,
                    physical: 0,
                    reserved: 0,
                    available: 0,
                    unknown: 0,
                    missing_warehouse: 0,
                  },
                ],
              };
            if (emptyFacet)
              return {
                rows: [
                  {
                    records: 0,
                    physical: 0,
                    reserved: 0,
                    available: 0,
                    unknown: 0,
                    missing_warehouse: 0,
                  },
                ],
              };
            return {
              rows: [
                {
                  records: 3,
                  physical: 5,
                  reserved: 2,
                  available: 3,
                  unknown: 1,
                  missing_warehouse: 1,
                },
              ],
            };
          }
          if (sql.includes("select state,count(*)"))
            return {
              rows: emptyFacet
                ? []
                : [
                    { state: "empty", records: 1 },
                    { state: "available", records: 1 },
                    ...(!filter ? [{ state: "unknown", records: 1 }] : []),
                  ],
            };
          if (sql.includes("select warehouse,count(*)"))
            return {
              rows: filter
                ? [{ warehouse: "Centro", records: 1 }]
                : [
                    { warehouse: "Centro", records: 2 },
                    { warehouse: "Sin almacén", records: 1 },
                  ],
            };
          if (sql.includes("select item_id,sku,location_id"))
            return {
              rows: badPage ? data.slice(0, 1) : emptyFacet ? [] : filter ? [data[0]] : data,
            };
          throw new Error("Unexpected SQL");
        },
      });
    },
  };
  return { calls, membership, db };
}
test("schema discovery fails closed on missing, ambiguous, nonnumeric or unallowlisted names", () => {
  assert.deepEqual(discoverStockSchema(columns), {
    itemsLink: itemLink,
    warehousesLink: warehouseLink,
  });
  assert.throws(() =>
    discoverStockSchema(columns.filter((row) => row.column_name !== "reserved_quantity")),
  );
  assert.throws(() =>
    discoverStockSchema([
      ...columns,
      ...columns
        .filter((row) => row.table_name === itemLink)
        .map((row) => ({ ...row, table_name: "seller_seller_inventory_inventory_item" })),
    ]),
  );
  assert.throws(() =>
    discoverStockSchema(
      columns.map((row) =>
        row.column_name === "stocked_quantity" ? { ...row, data_type: "text" } : row,
      ),
    ),
  );
  assert.throws(() => scopedStockSql({ itemsLink: "x;drop table", warehousesLink: warehouseLink }));
});

test("transaction enforces read-only and parameter-bound tenant before complete stock aggregates; unknown is not zero", async () => {
  const f = fixture();
  const out = await readSqlStock(ctx, f.membership, f.db, query, true);
  assert.equal(out.complete, true);
  assert.equal(out.matchedRecords, 3);
  assert.deepEqual(out.stockCounts, { all: 3, empty: 1, low: 0, available: 1, unknown: 1 });
  assert.equal(out.rows[2].locationId, undefined);
  assert.equal(out.rows[2].physical, null);
  assert.equal(out.rows[2].quality, "Sin almacén");
  assert.equal(out.rows[0].physical, 0);
  const fields = {
    kind: "Sin tipo",
    size: "Sin talla",
    brand: "Sin marca",
    color: "Sin color",
    category: "Sin categoría",
    status: "Sin estado",
    price: null,
  };
  const expected = totals(
    data.map((r) => ({
      fact: levelFact(fields, {
        location_id: r.location_id ?? undefined,
        location: r.location_id ? { name: r.warehouse } : undefined,
        stocked_quantity: r.physical === null ? undefined : Number(r.physical),
        reserved_quantity: r.reserved === null ? undefined : Number(r.reserved),
      }),
    })),
  );
  const { value, unpriced, ...masked } = expected;
  assert.deepEqual(out.totals, masked);
  assert(!("value" in out.totals));
  assert(out.rows.every((r) => !("name" in r) && !("price" in r)));
  assert(f.calls[2][0].includes("READ ONLY"));
  assert(
    f.calls.some(
      ([sql, b]) =>
        typeof sql === "string" && sql.includes("left join own_levels") && b?.seller === "seller-a",
    ),
  );
  assert(
    f.calls
      .filter(([sql]) => typeof sql === "string" && sql.includes("own_item_links"))
      .every(([sql, b]) => !sql.includes("seller-a") && b.seller === "seller-a"),
  );
  assert(out.plan.nodes.every((n) => !("Filter" in n)));
  assert.doesNotMatch(JSON.stringify(out.plan), /PRIVATE|seller_id/);
  assert.deepEqual(out.schemaEvidence.indexes[0].keys, [
    "seller_id",
    "inventory_item_id",
    "[expression]",
  ]);
});

test("wrong membership, forbidden role or invalid query perform no SQL", async () => {
  for (const [context, q, opts] of [
    [ctx, query, { wrongMembership: true }],
    [{ ...ctx, permissions: { products: "view" } }, query, {}],
    [ctx, { ...query, limit: 41 }, {}],
  ]) {
    const f = fixture(opts);
    await assert.rejects(readSqlStock(context, f.membership, f.db, q));
    assert(!f.calls.some((c) => c[0] === "transaction"));
  }
});

test("duplicates/dangling quantities fail partial without arbitrary totals; malformed page fails closed", async () => {
  const partial = fixture({ badIssue: true });
  const out = await readSqlStock(ctx, partial.membership, partial.db, query);
  assert.equal(out.complete, false);
  assert.equal(out.issues.duplicate_items, 1);
  assert.equal(out.totals, null);
  assert.equal(out.rows.length, 0);
  assert(
    !partial.calls.some(([sql]) => sql.includes?.("count(*) filter(where available is null)")),
  );
  const badPage = fixture({ badPage: true });
  await assert.rejects(readSqlStock(ctx, badPage.membership, badPage.db, query));
  const badSchema = fixture({ unknownSchema: true });
  const unsupported = await readSqlStock(ctx, badSchema.membership, badSchema.db, query);
  assert.equal(unsupported.complete, false);
  assert.equal(unsupported.partialReason, "unverified-schema");
  assert(!badSchema.calls.some(([sql]) => sql.includes?.("own_item_links")));
});

test("warehouse selection, stock counts and facet scope preserve selected absent choice", async () => {
  const filter = fixture({ filter: true });
  const a = await readSqlStock(ctx, filter.membership, filter.db, {
    ...query,
    stock: "empty",
    warehouse: "Centro",
  });
  assert.equal(a.matchedRecords, 1);
  assert.equal(a.stockCounts.all, 2);
  assert.equal(a.stockCounts.empty, 1);
  assert.deepEqual(a.facets, [{ value: "Centro", count: 1 }]);
  assert.equal(a.rows[0].state, "empty");
  const empty = fixture({ emptyFacet: true });
  const b = await readSqlStock(ctx, empty.membership, empty.db, { ...query, warehouse: "Ausente" });
  assert.equal(b.matchedRecords, 0);
  assert.deepEqual(b.facets, [
    { value: "Centro", count: 2 },
    { value: "Sin almacén", count: 1 },
    { value: "Ausente", count: 0 },
  ]);
  assert.deepEqual(b.rows, []);
});
