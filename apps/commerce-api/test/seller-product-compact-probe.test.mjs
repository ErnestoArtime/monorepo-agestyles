import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";
const {
  projectCompactSqlRows,
  assembleCompactCommercial,
  projectCompactDiagnostic,
  verifyLegacyCommercialParity,
} = await import("../src/lib/seller-product-compact-probe.ts");
const raw = [
  {
    id: "p1",
    title: "Camiseta 10",
    status: "published",
    created_at: "2026-12-01",
    archived: false,
    authored: false,
    total: 3,
    variants: [
      ["v1", "M", null, "own-sku", 1],
      ["v2", "L", null, "own-sku2", 1],
    ],
    categories: [["c", "Ropa"]],
  },
  {
    id: "p2",
    title: "Camiseta 2",
    status: "published",
    created_at: "2026-12-02",
    archived: false,
    authored: false,
    total: 3,
    variants: [["v3", "M", null, "own-zero", 1]],
    categories: [["c", "Ropa"]],
  },
  {
    id: "p3",
    title: "Borrador",
    status: "draft",
    created_at: "2026-12-03",
    archived: false,
    authored: true,
    total: 3,
    variants: [["v4", "Única", "master-draft", null, 0]],
    categories: [],
  },
];
const data = projectCompactSqlRows(raw, 10).data;
const ownGraph = [
  { id: "o1", seller_id: "A", product_id: "p1", variant_id: "v1", sku: "own-sku" },
  { id: "o2", seller_id: "A", product_id: "p1", variant_id: "v2", sku: "own-sku2" },
  { id: "o3", seller_id: "A", product_id: "p2", variant_id: "v3", sku: "own-zero" },
];
const publicRow = (variant, product, id, amount, quantity) => ({
  id,
  seller_id: "A",
  product_id: product,
  variant_id: variant,
  sku: variant === "v1" ? "own-sku" : "own-zero",
  calculated_price: { calculated_amount: amount, currency_code: "usd" },
  inventory_quantity: quantity,
  in_stock: quantity > 0,
});
const input = {
  ownGraph,
  currency: "usd",
  complete: true,
  nativeDraftVariantIds: new Set(["v4"]),
  publicRows: [publicRow("v1", "p1", "o1", 35, 2), publicRow("v3", "p2", "o3", 20, 0)],
  privateRows: [
    {
      product_id: "p1",
      variant_id: "v1",
      sku: "own-sku",
      price: 40,
      currency_code: "usd",
      available: 3,
    },
    {
      product_id: "p1",
      variant_id: "v2",
      sku: "own-sku2",
      price: 50,
      currency_code: "usd",
      available: null,
    },
    {
      product_id: "p2",
      variant_id: "v3",
      sku: "own-zero",
      price: 20,
      currency_code: "usd",
      available: 0,
    },
    { product_id: "p3", variant_id: "v4", price: null, currency_code: "usd", available: 1 },
  ],
  sales: [{ product_id: "p1", starts_at: null, ends_at: "2027-02-01" }],
};
const rights = { products: "manage", offers: "manage", inventory: "manage" };
test("compact tuple counts, cap, identity, no foreign SKU or ambiguity", () => {
  assert.equal(data.length, 3);
  assert.throws(() => projectCompactSqlRows(raw, 2), /cap/);
  assert.throws(
    () =>
      projectCompactSqlRows(
        [{ ...raw[0], total: 1, variants: [["v1", "M", "foreign", "own", 1]] }],
        10,
      ),
    /authorship/,
  );
  assert.throws(
    () =>
      projectCompactSqlRows([{ ...raw[0], total: 1, variants: [["v1", "M", null, null, 2]] }], 10),
    /Ambiguous/,
  );
  assert.throws(
    () => projectCompactSqlRows([{ ...raw[0], total: 1, variants: [["v1", "M"]] }], 10),
    /Malformed/,
  );
});
test("public computed beats private base, exact grouped unknown stock, draft native proof", async () => {
  const facts = assembleCompactCommercial(data, "A", input);
  assert.deepEqual(verifyLegacyCommercialParity(data, input, facts), {
    exactPrices: 3,
    exactKnownStock: 2,
    unknownVsPartial: 1,
  });
  const page = await projectCompactDiagnostic(
    data,
    "A",
    { sort: "name" },
    facts.variants,
    facts.commercial,
    rights,
  );
  assert.deepEqual(
    page.rows.map((r) => r.product.id),
    ["p3", "p2", "p1"],
  );
  const p = page.rows.find((r) => r.product.id === "p1");
  assert.equal(p.price.amount, 35);
  assert.equal(p.sharePrice.amount, 35);
  assert.equal(p.available, null);
  assert.equal(p.variantStock[0].available, 2);
  assert.equal(p.variantStock[1].available, null);
  assert.equal(
    (
      await projectCompactDiagnostic(
        data,
        "A",
        { stock: "out" },
        facts.variants,
        facts.commercial,
        rights,
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await projectCompactDiagnostic(
        data,
        "A",
        { stock: "low" },
        facts.variants,
        facts.commercial,
        rights,
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await projectCompactDiagnostic(
        data,
        "A",
        { stock: "unpriced" },
        facts.variants,
        facts.commercial,
        rights,
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await projectCompactDiagnostic(
        data,
        "A",
        { stock: "sale" },
        facts.variants,
        facts.commercial,
        rights,
      )
    ).count,
    1,
  );
  assert.equal(
    (
      await projectCompactDiagnostic(
        data,
        "A",
        { q: "own-sku2" },
        facts.variants,
        facts.commercial,
        rights,
      )
    ).count,
    1,
  );
  const masked = await projectCompactDiagnostic(data, "A", {}, facts.variants, facts.commercial, {
    products: "view",
    offers: "none",
    inventory: "none",
  });
  assert.equal(masked.shareableCount, null);
  assert(masked.rows.every((x) => !Object.hasOwn(x, "price") && !Object.hasOwn(x, "available")));
  await assert.rejects(
    projectCompactDiagnostic(data, "A", { sort: "price" }, facts.variants, facts.commercial, {
      products: "view",
      offers: "none",
      inventory: "view",
    }),
    { code: "forbidden" },
  );
});
test("fail closed on wrong offer identity, currency, missing private row/native proof, duplicates, partial source", () => {
  for (const change of [
    { publicRows: [{ ...input.publicRows[0], id: "foreign" }] },
    { publicRows: [{ ...input.publicRows[0], seller_id: "B" }] },
    {
      publicRows: [
        {
          ...input.publicRows[0],
          calculated_price: { calculated_amount: 1, currency_code: "eur" },
        },
      ],
    },
    { publicRows: [input.publicRows[0], input.publicRows[0]] },
    { privateRows: input.privateRows.slice(1) },
    { nativeDraftVariantIds: new Set() },
    { ownGraph: [...ownGraph, ownGraph[0]] },
    { complete: false },
  ])
    assert.throws(() => assembleCompactCommercial(data, "A", { ...input, ...change }));
});
test("EUR display without USD share, public stock-only does not backfill private display price", async () => {
  const pub = {
    ...input.publicRows[0],
    calculated_price: { calculated_amount: 49, currency_code: "eur" },
  };
  const facts = assembleCompactCommercial(data, "A", {
    ...input,
    currency: "eur",
    publicRows: [pub, { ...input.publicRows[1], calculated_price: null }],
  });
  const page = await projectCompactDiagnostic(
    data,
    "A",
    {},
    facts.variants,
    facts.commercial,
    rights,
  );
  assert.equal(page.rows.find((r) => r.product.id === "p1").price.currency_code, "eur");
  assert.equal(page.rows.find((r) => r.product.id === "p1").sharePrice, null);
  assert.equal(page.rows.find((r) => r.product.id === "p2").price, null);
});
