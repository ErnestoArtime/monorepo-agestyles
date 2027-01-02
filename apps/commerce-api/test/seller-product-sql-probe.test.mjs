import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";
const { productSqlBindings, productSqlIds, productSqlPage, productSqlVisibilityIds } =
  await import("../src/lib/seller-product-sql-probe.ts");
const { verifyActualSqlProductIds } = await import("../src/lib/seller-product-sql-actual.ts");
const { parseProductPage } = await import("../src/lib/seller-product-page.ts");
test("bind scoped seller and exact shared token families without SQL interpolation", async () => {
  const seller = "seller' OR 1=1 --";
  const q = parseProductPage({ q: "Tállà M Pulóver Zapato", limit: "1", category: "cat' %" });
  const b = await productSqlBindings(seller, q);
  assert.equal(b.seller, seller);
  assert.equal(b.category, "cat' %");
  assert.deepEqual(JSON.parse(b.words), [
    { value: "m", kind: "size" },
    { value: "pulover", kind: "alias" },
    { value: "zapato", kind: "word" },
  ]);
  const sql = productSqlIds();
  assert(!sql.includes(seller));
  assert(sql.includes("o.seller_id=:seller"));
  assert(sql.includes("o.variant_id=v.id") === false); // set based exact join below
  assert(sql.includes("own.variant_id=v.id") && sql.includes("own.product_id=v.product_id"));
  assert(sql.includes("p.deleted_at is null"));
  assert(sql.includes("c.deleted_at is null"));
  assert(sql.includes("a.deleted_at is null"));
  assert(productSqlIds("synthetic").includes('pg_temp."agprod_product"'));
  assert(productSqlPage().includes("limit :limit offset :offset"));
  await assert.rejects(productSqlBindings("A", parseProductPage({ stock: "out" })));
  await assert.rejects(productSqlBindings("A", parseProductPage({ sort: "price" })));
});
const rows = [
  {
    id: "shared",
    title: "Camiseta",
    status: "published",
    variants: [{ id: "v", title: "M", sku: "MASTER-FOREIGN" }],
    categories: [{ id: "c", name: "Ropa" }],
  },
  {
    id: "own",
    title: "Pantalón",
    status: "draft",
    variants: [{ id: "ov", title: "L", sku: "OWN-MASTER" }],
    categories: [{ id: "c", name: "Ropa" }],
  },
];
const offers = [
  { seller_id: "A", product_id: "shared", variant_id: "v", sku: "OWN-SKU" },
  { seller_id: "B", product_id: "shared", variant_id: "v", sku: "FOREIGN-SKU" },
  { seller_id: "A", product_id: "own", variant_id: "v", sku: "WRONG-LINK" },
];
const authors = [{ product_id: "own", product_change: { created_by: "A" } }];
test("actual parity harness detects wrong SQL scope/result, excludes foreign and mislinked SKU", async () => {
  const expectedByQuery = [["own", "shared"], ["shared"], [], [], ["own"]];
  const queries = [
    {},
    { q: "OWN-SKU" },
    { q: "FOREIGN-SKU" },
    { q: "WRONG-LINK" },
    { q: "OWN-MASTER" },
  ];
  let i = 0;
  const db = {
    raw: async (sql) => {
      if (sql === productSqlVisibilityIds()) return { rows: rows.map(({ id }) => ({ id })) };
      const expected = expectedByQuery[Math.floor(i++ / 2)];
      if (sql === productSqlIds()) return { rows: expected.map((id) => ({ id })) };
      return { rows: [{ count: expected.length, ambiguous: 0, ids: expected }] };
    },
  };
  const report = await verifyActualSqlProductIds(db, "A", rows, offers, authors, queries);
  assert.equal(report.visibilityCount, 2);
  assert.deepEqual(
    report.report.map((x) => x.matched),
    [2, 1, 0, 0, 1],
  );
  const wrong = { raw: async () => ({ rows: [{ id: "foreign" }] }) };
  await assert.rejects(
    verifyActualSqlProductIds(wrong, "A", rows, offers, authors, queries),
    /visibility differs/,
  );
  await assert.rejects(
    verifyActualSqlProductIds(db, "A", rows, [...offers, offers[0]], authors, queries),
    /Duplicate own offer/,
  );
});

test("optional synthetic SQL benchmark refuses default and non-disposable origins", async () => {
  const { assertDisposableProductSqlEnv } = await import("../src/lib/seller-product-sql-bench.ts");
  const env = {
    AGESTYLES_PRODUCT_SQL_PROBE: "true",
    AGESTYLES_CI_DISPOSABLE: "true",
    EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
    DATABASE_URL: "postgres://lab:synthetic@127.0.0.1:15472/agestyles_mercur_lab",
  };
  assert.doesNotThrow(() => assertDisposableProductSqlEnv(env));
  for (const change of [
    { AGESTYLES_PRODUCT_SQL_PROBE: "false" },
    { AGESTYLES_CI_DISPOSABLE: "false" },
    { DATABASE_URL: "postgres://lab:x@other:15472/agestyles_mercur_lab" },
    { EXPO_PUBLIC_MEDUSA_URL: "https://example.invalid" },
  ]) {
    assert.throws(() => assertDisposableProductSqlEnv({ ...env, ...change }));
  }
});

test("PostgreSQL Knex bindings never see regex question marks; aliases remain equivalent", () => {
  const sql = productSqlIds();
  assert(
    !sql.includes("?"),
    "Knex PostgreSQL positionBindings rewrites unescaped question marks even inside string literals",
  );
  const patterns = [...sql.matchAll(/b\.searchable ~ '([^']+)'/g)].map(
    (match) => new RegExp(match[1]),
  );
  assert.equal(patterns.length, 2);
  const prior = /\b(pullover|pulover)(es|s)?\b|\bcamisetas?\b/;
  for (const word of [
    "pullover",
    "pulloveres",
    "pullovers",
    "pulover",
    "puloveres",
    "pulovers",
    "camiseta",
    "camisetas",
    "camiseta2",
    "camisetass",
    "pulp",
    "pullovere",
    "_camiseta",
    "camiseta_",
    "xcamiseta",
    "camiseta-azul",
    "(camiseta)",
    "a pullover m",
  ]) {
    assert.equal(
      patterns.some((pattern) => pattern.test(word)),
      prior.test(word),
      word,
    );
  }
  assert(sql.includes("lower(trim(v.title)) not in ('default','default variant')"));
});

test("JIT plan evidence keeps only numeric plan metrics and excludes expressions", async () => {
  const { sanitizeProductPlan } = await import("../src/lib/seller-product-sql-bench.ts");
  const report = sanitizeProductPlan({
    "Planning Time": 1.2,
    "Execution Time": 40,
    Settings: { jit: "on", secret: "private" },
    JIT: { Functions: 4, Timing: { Total: 30, extra: "private" }, Options: { Inlining: true } },
    Plan: {
      "Node Type": "Nested Loop",
      "Total Cost": 600000,
      "Actual Rows": 3,
      Filter: "private",
      Plans: [{ "Node Type": "Index Scan", "Actual Loops": 5, "Relation Name": "private" }],
    },
  });
  assert.equal(report.nodes.length, 2);
  assert.equal(report.nodes[0]["Total Cost"], 600000);
  assert.equal(report.nodes[1]["Actual Loops"], 5);
  assert.equal(report.nodes[1].path, "0.0");
  assert.equal(report.jit.timing.Total, 30);
  assert.deepEqual(report.settings, { jit: "on" });
  assert(!JSON.stringify(report).includes("private"));
  assert.equal(sanitizeProductPlan({ Plan: {} }).jit, null);
});
