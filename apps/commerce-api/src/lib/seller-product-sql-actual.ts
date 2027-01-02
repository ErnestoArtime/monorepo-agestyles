/** Verify actual SQL text/visibility against exact Graph + shared list rules, in disposable probe only. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  productSqlBindings,
  productSqlIds,
  productSqlPage,
  productSqlVisibilityIds,
} from "./seller-product-sql-probe";
import { parseProductPage } from "./seller-product-page";
type Row = Record<string, unknown>;
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export async function verifyActualSqlProductIds(
  db: Sql,
  seller: string,
  graph: Row[],
  offers: Row[],
  creations: Row[],
  queries: Record<string, unknown>[],
) {
  const { filterProducts, searchProducts, isArchived } =
    await import("@agestyles/domain/product-list");
  const authors = new Map<string, unknown[]>();
  for (const row of creations) {
    const key = String(row.product_id);
    const list = authors.get(key) ?? [];
    list.push((row.product_change as Row | undefined)?.created_by);
    authors.set(key, list);
  }
  const skuByVariant = new Map<string, string | null>();
  const productByVariant = new Map<string, string>();
  for (const p of graph)
    for (const v of (p.variants as Row[] | undefined) ?? [])
      productByVariant.set(String(v.id), String(p.id));
  for (const o of offers) {
    const id = String(o.variant_id);
    if (o.seller_id !== seller || productByVariant.get(id) !== o.product_id) continue;
    assert(!skuByVariant.has(id), "Duplicate own offer facts must not choose arbitrary SKU");
    skuByVariant.set(id, o.sku == null ? null : String(o.sku));
  }
  const items = graph.map((p) => {
    const id = String(p.id);
    const authorList = authors.get(id);
    const verified = !!authorList?.length && authorList.every((a) => a === seller);
    return {
      id,
      title: String(p.title ?? ""),
      status: String(p.status ?? ""),
      metadata: p.metadata as Record<string, unknown> | null | undefined,
      categories: ((p.categories as Row[] | undefined) ?? []).map((c) => ({
        id: String(c.id),
        name: String(c.name),
      })),
      variants: ((p.variants as Row[] | undefined) ?? []).map((v) => ({
        id: String(v.id),
        title: String(v.title ?? ""),
        sku: (verified && v.sku ? String(v.sku) : skuByVariant.get(String(v.id))) ?? null,
      })),
    };
  });
  const visibility = await db.raw(
    productSqlVisibilityIds(),
    await productSqlBindings(seller, parseProductPage({})),
  );
  assert.deepEqual(
    visibility.rows.map((r) => String(r.id)).sort(),
    items.map((p) => p.id).sort(),
    "Exact SQL visibility differs from pinned Graph",
  );
  const report: {
    query: Record<string, unknown>;
    matched: number;
    hash: string;
    pageBytes: number;
    elapsedMs: number;
    queries: number;
  }[] = [];
  for (const raw of queries) {
    const q = parseProductPage(raw),
      bindings = await productSqlBindings(seller, q);
    const expected = searchProducts(
      filterProducts(items, q.filters, { stock: new Map(), prices: new Map(), sales: new Map() }),
      q.q,
    )
      .filter(
        (p) =>
          (q.status === "archived") === isArchived(p) &&
          (q.status === "all" || q.status === "archived" || p.status === q.status),
      )
      .map((p) => p.id)
      .sort();
    const started = performance.now();
    const sql = await db.raw(productSqlIds(), bindings);
    assert.deepEqual(
      sql.rows.map((r) => String(r.id)).sort(),
      expected,
      "Exact SQL filter differs from shared product-list",
    );
    const page = await db.raw(productSqlPage(), bindings);
    assert.equal(page.rows[0]?.count, expected.length);
    assert.equal(page.rows[0]?.ambiguous, 0);
    assert.deepEqual(page.rows[0]?.ids, expected.slice(q.offset, q.offset + q.limit));
    report.push({
      query: raw,
      matched: expected.length,
      hash: hash(expected),
      pageBytes: Buffer.byteLength(JSON.stringify(page.rows[0])),
      elapsedMs: performance.now() - started,
      queries: 2,
    });
  }
  return {
    visibilityCount: items.length,
    visibilityHash: hash(items.map((p) => p.id).sort()),
    report,
  };
}
