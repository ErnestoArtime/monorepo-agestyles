/** AG future diagnostic: read schema and exercise isolated temporary SQL shape.
 * No migration or runtime API. Only callable by disposable medusa exec after exact guards.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  REQUIRED_PRODUCT_COLUMNS,
  productSqlBindings,
  productSqlIds,
  productSqlPage,
} from "./seller-product-sql-probe";
import { parseProductPage } from "./seller-product-page";
type Sql = {
  raw(
    sql: string,
    bindings?: Record<string, unknown>,
  ): Promise<{ rows: Record<string, unknown>[] }>;
};
type Database = Sql & {
  transaction<T>(fn: (trx: Sql) => Promise<T>): Promise<T>;
};
/** Explicit optional experiment; default normal CI never enters SQL temp benchmark. */
export function assertDisposableProductSqlEnv(env: Record<string, string | undefined>) {
  assert.equal(
    env.AGESTYLES_PRODUCT_SQL_PROBE,
    "true",
    "Optional SQL probe must be explicitly enabled",
  );
  assert.equal(env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(env.EXPO_PUBLIC_MEDUSA_URL, "http://127.0.0.1:19081");
  const db = new URL(env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
}
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export async function verifyProductSchema(db: Sql) {
  const { rows } = await db.raw(
    "select table_name,column_name from information_schema.columns where table_schema=current_schema()",
  );
  const missing = Object.entries(REQUIRED_PRODUCT_COLUMNS).flatMap(([table, columns]) =>
    columns
      .filter((column) => !rows.some((r) => r.table_name === table && r.column_name === column))
      .map((column) => table + "." + column),
  );
  assert.deepEqual(missing, [], "Pinned migrated schema differs from probe");
}
const tempDDL = [
  "create temp table agprod_product(id text primary key,title text,status text,metadata jsonb,created_at timestamptz,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_seller(product_id text,seller_id text,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_change(id text primary key,created_by text,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_change_action(id text primary key,product_id text,product_change_id text,action text,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_variant(id text primary key,product_id text,title text,sku text,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_category(id text primary key,name text,deleted_at timestamptz) on commit drop",
  "create temp table agprod_product_category_product(product_id text,product_category_id text,primary key(product_id,product_category_id)) on commit drop",
  "create temp table agprod_offer(id text primary key,seller_id text,product_id text,variant_id text,sku text,deleted_at timestamptz) on commit drop",
  // Index shapes modeled after pinned source; not DDL against actual Medusa tables.
  "create index on agprod_product_seller(product_id,seller_id) where deleted_at is null",
  "create index on agprod_product_change_action(product_id) where deleted_at is null",
  "create index on agprod_product_change(created_by) where deleted_at is null",
  "create index on agprod_product_variant(product_id) where deleted_at is null",
  "create index on agprod_offer(product_id,seller_id) where deleted_at is null",
  "create index on agprod_offer(variant_id) where deleted_at is null",
];
export async function seedTemp(db: Sql, n: number) {
  await db.raw("set local statement_timeout = '10s'");
  for (const q of tempDDL) await db.raw(q);
  // Use deterministic generated fixtures; no production table writes.
  await db.raw(
    `insert into agprod_product
    select 'p'||g, case g%4 when 0 then 'Pantalón ' when 1 then 'Pantalones ' when 2 then 'Camiseta ' else 'Calzado ' end||g,
    case when g%5 in (3,4) then 'draft' else 'published' end,
    case when g%5=3 and g%7=0 then '{"agestyles_archived_at":"2026-12-01"}'::jsonb else '{}'::jsonb end,
    '2026-01-01'::timestamptz + g * interval '1 second',
    case when g%31=0 then now() else null end
    from generate_series(1,cast(:n as integer)) g`,
    { n },
  );
  await db.raw(
    `insert into agprod_product_seller
    select 'p'||g,case when g%5=1 then 'A' else 'B' end,case when g%13=0 then now() else null end
    from generate_series(1,cast(:n as integer)) g where g%5 in (1,2)`,
    { n },
  );
  await db.raw(
    `insert into agprod_product_change
    select 'c'||g,case when g%5=3 then 'A' else 'B' end,case when g%19=0 then now() else null end
    from generate_series(1,cast(:n as integer)) g where g%5 in (3,4)`,
    { n },
  );
  await db.raw(
    `insert into agprod_product_change_action
    select 'a'||g,'p'||g,'c'||g,'PRODUCT_ADD',case when g%23=0 then now() else null end
    from generate_series(1,cast(:n as integer)) g where g%5 in (3,4)`,
    { n },
  );
  await db.raw(
    `insert into agprod_product_variant
    select 'v'||g||'-'||j,'p'||g,(array['S','M','L','XL','XXL','XXXL'])[j]||' / Azul','MASTER-'||g||'-'||j,
    case when g%37=0 and j=6 then now() else null end
    from generate_series(1,cast(:n as integer)) g cross join generate_series(1,6) j`,
    { n },
  );
  await db.raw(
    "insert into agprod_product_category values ('cat0','Ropa',null),('cat1','Calzado',null)",
  );
  await db.raw(
    `insert into agprod_product_category_product select 'p'||g,'cat'||(g/4)%2 from generate_series(1,cast(:n as integer)) g`,
    { n },
  );
  for (const seller of ["A", "B"])
    await db.raw(
      `insert into agprod_offer
    select 'o'||cast(:seller as text)||g||'-'||j,cast(:seller as text),'p'||g,'v'||g||'-'||j,
    case when :seller='B' and g=5 and j=1 then 'A-SKU-1-1' else cast(:seller as text)||'-SKU-'||g||'-'||j end,case when g%41=0 and j=5 then now() else null end
    from generate_series(1,cast(:n as integer)) g cross join generate_series(1,6) j`,
      { n, seller },
    );
  for (const t of Object.keys(REQUIRED_PRODUCT_COLUMNS))
    await db.raw("analyze pg_temp.agprod_" + t);
}
async function expectedSynthetic(n: number, seller: string, raw: Record<string, unknown>) {
  const { searchProducts, filterProducts, isArchived } =
    await import("@agestyles/domain/product-list");
  type FixtureVariant = { id: string; title: string; sku: string | undefined };
  const items: {
    id: string;
    title: string;
    status: "draft" | "published";
    metadata: { agestyles_archived_at?: string };
    categories: { id: string; name: string }[];
    variants: FixtureVariant[];
  }[] = [];
  for (let g = 1; g <= n; g++) {
    if (g % 31 === 0) continue;
    const isDraft = g % 5 === 3 || g % 5 === 4;
    const ownsDraft = (seller === "A" ? g % 5 === 3 : g % 5 === 4) && g % 19 !== 0 && g % 23 !== 0;
    const restricted = (g % 5 === 1 || g % 5 === 2) && g % 13 !== 0;
    const ownAssignment = seller === "A" ? g % 5 === 1 : g % 5 === 2;
    if (isDraft ? !ownsDraft : restricted && !ownAssignment) continue;
    const variants: FixtureVariant[] = [];
    for (let j = 1; j <= 6; j++) {
      if (g % 37 === 0 && j === 6) continue;
      const sku = ownsDraft
        ? "MASTER-" + g + "-" + j
        : g % 41 === 0 && j === 5
          ? undefined
          : seller === "B" && g === 5 && j === 1
            ? "A-SKU-1-1"
            : seller + "-SKU-" + g + "-" + j;
      variants.push({
        id: "v" + g + "-" + j,
        title: ["S", "M", "L", "XL", "XXL", "XXXL"][j - 1] + " / Azul",
        sku,
      });
    }
    items.push({
      id: "p" + g,
      title: ["Pantalón", "Pantalones", "Camiseta", "Calzado"][g % 4] + " " + g,
      status: isDraft ? "draft" : "published",
      metadata: g % 5 === 3 && g % 7 === 0 ? { agestyles_archived_at: "2026-12-01" } : {},
      categories: [
        {
          id: "cat" + (Math.floor(g / 4) % 2),
          name: Math.floor(g / 4) % 2 ? "Calzado" : "Ropa",
        },
      ],
      variants,
    });
  }
  const q = parseProductPage(raw);
  return searchProducts(
    filterProducts(items, q.filters, {
      stock: new Map(),
      prices: new Map(),
      sales: new Map(),
    }),
    q.q,
  )
    .filter(
      (p) =>
        (q.status === "archived") === isArchived(p) &&
        (q.status === "all" || q.status === "archived" || p.status === q.status),
    )
    .map((p) => p.id)
    .sort();
}

const numericPlanFields = [
  "Startup Cost",
  "Total Cost",
  "Plan Rows",
  "Plan Width",
  "Actual Startup Time",
  "Actual Total Time",
  "Actual Rows",
  "Actual Loops",
  "Rows Removed by Filter",
  "Rows Removed by Join Filter",
  "Local Hit Blocks",
  "Local Read Blocks",
  "Local Dirtied Blocks",
  "Local Written Blocks",
  "Temp Read Blocks",
  "Temp Written Blocks",
  "Shared Hit Blocks",
  "Shared Read Blocks",
  "Shared Dirtied Blocks",
  "Shared Written Blocks",
  "Sort Space Used",
  "Hash Buckets",
  "Hash Batches",
  "Peak Memory Usage",
] as const;
const settingNames = [
  "jit",
  "jit_above_cost",
  "jit_inline_above_cost",
  "jit_optimize_above_cost",
  "jit_provider",
  "work_mem",
  "shared_buffers",
  "max_parallel_workers_per_gather",
  "max_parallel_workers",
  "parallel_setup_cost",
  "parallel_tuple_cost",
] as const;
const pick = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((key) => key in o).map((key) => [key, o[key]]));
type PlanNode = Record<string, unknown> & { Plans?: PlanNode[] };
export function sanitizeProductPlan(plan: Record<string, unknown>) {
  const nodes: Record<string, unknown>[] = [];
  const walk = (node: PlanNode, path: string) => {
    nodes.push({
      path,
      ...pick(node, [
        "Node Type",
        "Parent Relationship",
        "Join Type",
        "Sort Method",
        "Sort Space Type",
      ]),
      ...pick(node, numericPlanFields),
    });
    node.Plans?.forEach((child, i) => walk(child, path + "." + i));
  };
  assert(plan.Plan && typeof plan.Plan === "object");
  walk(plan.Plan as PlanNode, "0");
  const jit = plan.JIT as Record<string, unknown> | undefined;
  return {
    ...pick(plan, ["Planning Time", "Execution Time"]),
    settings: pick((plan.Settings ?? {}) as Record<string, unknown>, settingNames),
    jit: jit
      ? {
          ...pick(jit, ["Functions"]),
          options: pick((jit.Options ?? {}) as Record<string, unknown>, [
            "Inlining",
            "Optimization",
            "Expressions",
            "Deforming",
          ]),
          timing: pick((jit.Timing ?? {}) as Record<string, unknown>, [
            "Generation",
            "Inlining",
            "Optimization",
            "Emission",
            "Total",
          ]),
        }
      : null,
    nodes,
  };
}
async function pairedProductJitBench(db: Database) {
  const report: Record<string, unknown>[] = [];
  const deadline = performance.now() + 120_000;
  for (const n of [300, 1000]) {
    await db.transaction(async (trx) => {
      await seedTemp(trx, n);
      const settingRows = await trx.raw(
        "select name,setting,unit from pg_settings where name = any(cast(:names as text[])) order by name",
        { names: [...settingNames] },
      );
      const server = await trx.raw(
        "select current_setting('server_version_num') as version, pg_jit_available() as available",
      );
      const baseline = settingRows.rows.find((r) => r.name === "jit")?.setting;
      assert(baseline === "on" || baseline === "off");
      const available = server.rows[0]?.available === true;
      report.push({
        n,
        server: server.rows[0],
        settings: settingRows.rows,
        comparableJit: available && baseline === "on",
      });
      const setJit = async (arm: "baseline" | "off") => {
        assert(performance.now() < deadline, "Paired diagnostic total budget exceeded");
        await trx.raw("select set_config('jit',:value,true)", {
          value: arm === "baseline" ? baseline : "off",
        });
      };
      for (const raw of [{}, { q: "Talla M pullover" }]) {
        const binding = await productSqlBindings("A", parseProductPage(raw));
        const expected = await expectedSynthetic(n, "A", raw);
        const page = async () => {
          const start = performance.now();
          const observed = await trx.raw(productSqlPage("synthetic"), binding);
          const ms = performance.now() - start;
          assert.equal(observed.rows[0]?.count, expected.length);
          assert.equal(observed.rows[0]?.ambiguous, 0);
          assert.deepEqual(observed.rows[0]?.ids, expected.slice(0, 40));
          return ms;
        };
        const arms = ["baseline", ...(available && baseline === "on" ? ["off"] : [])] as (
          "baseline" | "off"
        )[];
        for (const arm of arms) {
          await setJit(arm);
          const full = await trx.raw(productSqlIds("synthetic"), binding);
          assert.deepEqual(full.rows.map((r) => r.id).sort(), expected);
          await page();
        }
        const pairs: Record<string, number>[] = [];
        for (let i = 0; i < 10; i++) {
          const pair: Record<string, number> = {};
          for (const arm of i % 2 === 0 ? arms : [...arms].reverse()) {
            await setJit(arm);
            pair[arm] = await page();
          }
          pairs.push(pair);
        }
        const plans: Record<string, unknown> = {};
        for (const arm of arms) {
          await setJit(arm);
          const { rows } = await trx.raw(
            "explain (analyze,buffers,settings,format json) " + productSqlPage("synthetic"),
            binding,
          );
          const plan = (rows[0]?.["QUERY PLAN"] as Record<string, unknown>[])?.[0];
          assert(plan && typeof plan["Execution Time"] === "number");
          plans[arm] = sanitizeProductPlan(plan);
        }
        const summary = Object.fromEntries(
          arms.map((arm) => {
            const sorted = pairs.map((pair) => pair[arm]!).sort((a, b) => a - b);
            return [arm, { p50: sorted[4], p95: sorted[9] }];
          }),
        );
        report.push({
          n,
          raw,
          match: expected.length,
          hash: hash(expected),
          pairs,
          summary,
          plans,
        });
      }
      // Restore the exact transaction setting before the normal cross-seller/duplicate oracle.
      await setJit("baseline");
      for (const raw of [{}, { q: "A-SKU-1-1" }, { q: "B-SKU" }, { status: "draft" }]) {
        const binding = await productSqlBindings("B", parseProductPage(raw));
        const expected = await expectedSynthetic(n, "B", raw);
        const actual = await trx.raw(productSqlIds("synthetic"), binding);
        assert.deepEqual(actual.rows.map((r) => r.id).sort(), expected);
      }
      await trx.raw("insert into agprod_offer values ('dup','A','p1','v1-1','A-DUP',null)");
      const binding = await productSqlBindings("A", parseProductPage({}));
      const dup = await trx.raw(productSqlPage("synthetic"), binding);
      assert(Number(dup.rows[0]?.ambiguous) > 0);
      if (available && baseline === "on") {
        await setJit("off");
        const dupOff = await trx.raw(productSqlPage("synthetic"), binding);
        assert.deepEqual(dupOff.rows, dup.rows);
      }
      await setJit("baseline");
      report.push({ n, sellerBParity: true, duplicateParity: true });
    });
  }
  return report;
}

export async function syntheticProductSqlBench(db: Database) {
  assertDisposableProductSqlEnv(process.env);
  if (process.env.AGESTYLES_PRODUCT_JIT_PROBE === "true") return pairedProductJitBench(db);
  const report: Record<string, unknown>[] = [];
  for (const n of [300, 1000, 10000]) {
    await db.transaction(async (trx) => {
      await seedTemp(trx, n);
      for (const raw of [
        {},
        { q: "Talla M pullover" },
        { q: "A-SKU" },
        { q: "A-SKU-1-1" },
        { q: "B-SKU" },
        { category: "cat0", kind: "pantalon", option: "l" },
        { status: "draft" },
        { status: "archived" },
      ]) {
        const q = parseProductPage(raw);
        const binding = await productSqlBindings("A", q);
        const expected = await expectedSynthetic(n, "A", raw);
        const observed = await trx.raw(productSqlIds("synthetic"), binding);
        assert.deepEqual(
          observed.rows.map((r) => r.id).sort(),
          expected,
          "Synthetic SQL/JS IDs differ",
        );
        const one = await trx.raw(productSqlPage("synthetic"), binding);
        assert.equal(one.rows[0]?.count, expected.length);
        assert.equal(one.rows[0]?.ambiguous, 0);
        // Only diagnostic ID paging: exact order of IDs is independent from JS name collation.
        assert.deepEqual(one.rows[0]?.ids, expected.slice(0, 40));
        const times: number[] = [];
        const bytes = Buffer.byteLength(JSON.stringify(one.rows[0]));
        // Time a broad and selective real query; all other cases still compare full parity.
        if (Object.keys(raw).length !== 0 && raw.q !== "Talla M pullover") {
          report.push({
            n,
            raw,
            match: expected.length,
            hash: hash(expected),
            bytes,
            parityOnly: true,
          });
          continue;
        }
        for (let i = 0; i < 10; i++) {
          const started = performance.now();
          const result = await trx.raw(productSqlPage("synthetic"), binding);
          times.push(performance.now() - started);
          assert.deepEqual(result.rows, one.rows);
        }
        const { rows } = await trx.raw(
          "explain (analyze,buffers,format json) " + productSqlPage("synthetic"),
          binding,
        );
        const plan = (rows[0]?.["QUERY PLAN"] as Record<string, any>[])?.[0];
        assert(plan && typeof plan["Execution Time"] === "number");
        const sorted = [...times].sort((a, b) => a - b);
        report.push({
          n,
          raw,
          match: expected.length,
          hash: hash(expected),
          bytes,
          p50: sorted[4],
          p95: sorted[9],
          times,
          executionMs: plan["Execution Time"],
          localHit: plan.Plan?.["Local Hit Blocks"] ?? null,
          localRead: plan.Plan?.["Local Read Blocks"] ?? null,
        });
      }
      // Second seller parity (no timing claim): an identical literal SKU in B must not
      // contaminate A's result, and B sees its own shared product independently.
      for (const raw of [{}, { q: "A-SKU-1-1" }, { q: "B-SKU" }, { status: "draft" }]) {
        const binding = await productSqlBindings("B", parseProductPage(raw));
        const expected = await expectedSynthetic(n, "B", raw);
        const actual = await trx.raw(productSqlIds("synthetic"), binding);
        assert.deepEqual(
          actual.rows.map((r) => r.id).sort(),
          expected,
          "Second seller SQL/JS IDs differ",
        );
      }
      // Deliberate duplicate exact seller variant in temp only: diagnostic must flag ambiguity.
      await trx.raw("insert into agprod_offer values ('dup','A','p1','v1-1','A-DUP',null)");
      const dup = await trx.raw(
        productSqlPage("synthetic"),
        await productSqlBindings("A", parseProductPage({})),
      );
      assert(Number(dup.rows[0]?.ambiguous) > 0, "Duplicate own variant offers must be detected");
    });
  }
  return report;
}
