import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProductPage, projectProductPage } from "../src/lib/seller-product-page.ts";
const p = (
  id,
  title,
  category = "c1",
  status = "published",
  variants = [{ id: id + "v", title: "M", sku: "master-" + id }],
) => ({
  id,
  title,
  status,
  created_at: "2026-01-01T00:00:00Z",
  categories: [{ id: category, name: category }],
  variants,
  metadata: { privateCost: 123 },
});
const products = [
  p("b", "Pantalón 2"),
  p("a", "Pantalón 2"),
  p("c", "Camiseta 2", "c2"),
  p(
    "d",
    "Calzado 1",
    "c3",
    "draft",
    Array.from({ length: 84 }, (_, i) => ({ id: "d" + i, title: "L", sku: null })),
  ),
  {
    ...p("e", "Oculto", "c2", "draft"),
    metadata: { agestyles_archived_at: "2026-01-01", privateCost: 777 },
  },
  p("foreign", "Otro vendedor", "foreign", "draft"),
];
const variant = (
  productId,
  variantId,
  available,
  sku,
  publicPrice = null,
  sellerId = "seller-a",
) => ({ sellerId, productId, variantId, available, sku, publicPrice });
const price = (amount) => ({ amount, currency_code: "usd", from: false });
const source = {
  products,
  complete: true,
  variants: [
    variant("a", "av", 2, "own-001", price(10)),
    variant("b", "bv", 0, "own-002"),
    variant("c", "cv", null, "own-003"),
    ...Array.from({ length: 84 }, (_, i) =>
      variant("d", "d" + i, i === 0 ? null : 1, "draft-" + i),
    ),
    variant("a", "av", 900, "FOREIGN-SECRET", price(999), "seller-b"),
    variant("foreign", "foreignv", 9, "FOREIGN-SKU", price(999)),
    variant("b", "av", 50, "WRONG-VARIANT", price(1)),
  ],
  commercial: [
    { sellerId: "seller-a", productId: "a", price: price(10), sale: { ends_at: "2027-01-10" } },
    { sellerId: "seller-a", productId: "b", price: price(20) },
    { sellerId: "seller-b", productId: "a", price: price(999) },
    { sellerId: "seller-a", productId: "foreign", price: price(999) },
  ],
};
const scope = {
  sellerId: "seller-a",
  memberId: "member-1",
  permissionsEnforced: true,
  products: "view",
  offers: "view",
  inventory: "view",
  visibleProductIds: new Set(["a", "b", "c", "d", "e"]),
  masterSkuVerifiedIds: new Set(["d", "e"]),
};
const ids = (page) => page.rows.map((r) => r.product.id);
const run = (q = {}, s = scope, x = source) => projectProductPage(s, q, x);
test("strict parser rejects foreign seller/scalar arrays and malformed options", () => {
  for (const q of [
    { seller_id: "seller-b" },
    { limit: "0" },
    { limit: "41" },
    { limit: ["1", "2"] },
    { offset: "-1" },
    { offset: "1e2" },
    { q: "x".repeat(121) },
    { status: "invented" },
    { stock: "unknown" },
    { sort: "constructor" },
    { q: "a\n" },
  ])
    assert.throws(() => parseProductPage(q), { code: "invalid-query" });
  assert.equal(parseProductPage({ limit: "1", q: "  hola  " }).q, "hola");
});
test("exact groups, stable ties and filters before pagination; complete aggregate not page only", async () => {
  const first = await run({ limit: "1", sort: "name" });
  assert.equal(first.count, 4);
  assert.equal(first.statusCounts.all, 4);
  assert.equal(first.statusCounts.archived, 1);
  assert.equal(first.shareableCount, 1);
  const all = [];
  for (let offset = 0; offset < first.count; offset++)
    all.push(...ids(await run({ limit: "1", sort: "name", offset: String(offset) })));
  assert.deepEqual(all, ["d", "c", "a", "b"]);
  const later = await run({ q: "draft-83", limit: "1" });
  assert.deepEqual(ids(later), ["d"]);
  assert.equal(later.rows[0].product.variants.length, 84);
  assert.equal(later.rows[0].available, null);
  assert.equal(later.rows[0].variantStock.length, 84);
  assert.deepEqual(ids(await run({ status: "archived" })), ["e"]);
  assert.equal((await run({ status: "all", offset: "4", limit: "1" })).nextOffset, null);
});
test("SKU of verified seller only; both cross-seller and mismatched variant IDs excluded before searches", async () => {
  const page = await run({ q: "own-001" });
  assert.deepEqual(ids(page), ["a"]);
  assert.equal(page.rows[0].product.variants[0].sku, "own-001");
  for (const q of ["FOREIGN-SECRET", "FOREIGN-SKU", "WRONG-VARIANT", "master-a", "Otro vendedor"])
    assert.equal((await run({ q })).count, 0);
  const raw = JSON.stringify(await run());
  for (const secret of ["FOREIGN", "WRONG-VARIANT", "privateCost", "999", "master-a"])
    assert(!raw.includes(secret));
});
test("zero vs unknown, values independent from public share; selected facet kept with zero", async () => {
  const out = await run({ stock: "out" });
  assert.deepEqual(ids(out), ["b"]);
  const low = await run({ stock: "low" });
  assert.deepEqual(ids(low), ["a"]);
  const priceLess = await run({ stock: "unpriced" });
  assert.deepEqual(new Set(ids(priceLess)), new Set(["c", "d"]));
  const a = (await run({ q: "own-001" })).rows[0];
  assert.deepEqual(a.price, price(10));
  assert.deepEqual(a.sharePrice, price(10));
  const b = (await run({ q: "own-002" })).rows[0];
  assert.equal(b.sharePrice, null);
  const scoped = await run({ category: "c3", option: "m" });
  assert.equal(scoped.count, 0);
  assert(scoped.facets.options.some((x) => x.value === "m" && x.count === 0));
});
test("role masks before sort, filters and counts; no hidden price or stock exposure", async () => {
  const role = { ...scope, offers: "none", inventory: "none" };
  const page = await run({}, role);
  for (const row of page.rows) {
    assert(!Object.hasOwn(row, "price"));
    assert(!Object.hasOwn(row, "available"));
    assert(!Object.hasOwn(row, "sharePrice"));
    assert(!Object.hasOwn(row, "sale"));
  }
  assert.equal(page.shareableCount, null);
  assert.deepEqual(page.facets.stock, []);
  for (const q of [
    { sort: "price" },
    { sort: "stock" },
    { stock: "unpriced" },
    { stock: "sale" },
    { stock: "out" },
  ])
    await assert.rejects(run(q, role), { code: "forbidden" });
  await assert.rejects(run({}, { ...scope, permissionsEnforced: false }), { code: "forbidden" });
  await assert.rejects(run({}, { ...scope, memberId: "" }), { code: "unauthorized" });
});
test("partial source never claims exact global counts, pagination or unpriced", async () => {
  const partial = { ...source, complete: false, partialReason: "limit" };
  const page = await run({}, scope, partial);
  assert.equal(page.complete, false);
  assert.equal(page.count, null);
  assert.equal(page.facets, null);
  assert.equal(page.nextOffset, null);
  assert.equal(page.observedCount, 4);
  assert.deepEqual((await run({ stock: "unpriced" }, scope, partial)).rows, []);
  await assert.rejects(run({}, scope, { ...source, complete: false }), { code: "invalid-source" });
});
test("duplicate or ambiguous authorized sources fail closed", async () => {
  await assert.rejects(
    run({}, scope, { ...source, products: [...source.products, source.products[0]] }),
    { code: "invalid-source" },
  );
  await assert.rejects(
    run({}, scope, { ...source, variants: [...source.variants, source.variants[0]] }),
    { code: "invalid-source" },
  );
  await assert.rejects(
    run({}, scope, { ...source, commercial: [...source.commercial, source.commercial[0]] }),
    { code: "invalid-source" },
  );
});

test("complete source cannot omit a verified product", async () => {
  await assert.rejects(
    run({}, scope, { ...source, products: source.products.filter((p) => p.id !== "c") }),
    { code: "invalid-source" },
  );
});
