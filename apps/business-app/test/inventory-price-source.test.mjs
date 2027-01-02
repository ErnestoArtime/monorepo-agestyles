import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inventoryPricePolicy,
  priceSourceFor,
  verifiedPriceOffers,
} from "../lib/inventory-price-source.ts";
import { catalogIndex, levelFact, admits, totals } from "../lib/inventory-analysis.ts";

const offer = {
  product_id: "p",
  variant_id: "v",
  sku: "001",
  price: 0,
  currency_code: "usd",
  available: 2,
};
const absent = { ...offer, variant_id: "w", sku: "002", price: null };

test("successful zero and absence are distinct from an unavailable or malformed price source", () => {
  assert.deepEqual(verifiedPriceOffers({ offers: [] }), []);
  assert.deepEqual(verifiedPriceOffers({ offers: [offer, absent] }), [offer, absent]);
  for (const response of [
    null,
    {},
    { offers: null },
    { offers: [null] },
    { offers: [{ ...offer, price: undefined }] },
    { offers: [{ ...offer, price: "0" }] },
    { offers: [{ ...offer, price: NaN }] },
    { offers: [{ ...offer, price: -1 }] },
    { offers: [offer, { ...offer, price: 100 }] },
  ])
    assert.equal(verifiedPriceOffers(response), null);
});

test("previous membership and permissions cannot authorize prices in the new scope", () => {
  const verified = { scope: "store-a/member-a", source: "verified" };
  assert.equal(priceSourceFor(true, "store-a/member-a", verified), "verified");
  assert.equal(priceSourceFor(true, "store-b/member-b", verified), "pending");
  assert.equal(priceSourceFor(false, "store-a/member-a", verified), "not-authorized");
  assert.equal(priceSourceFor(true, "store-a/member-a", null), "pending");
  assert.equal(
    priceSourceFor(true, "store-a/member-a", { ...verified, source: "unavailable" }),
    "unavailable",
  );
});

const rows = [offer, absent].map((o) => {
  const item = { id: o.variant_id, sku: o.sku };
  return {
    title: "Artículo",
    sku: o.sku,
    fact: levelFact(catalogIndex([], [offer, absent])(item).fields, {
      location_id: "warehouse",
      location: { name: "Centro" },
      stocked_quantity: 3,
    }),
  };
});

test("outage suspends only price filters, preserves stock and blocks filtered export until retry or explicit clearing", () => {
  const filters = { warehouse: "Centro", max: "0" };
  assert.equal(rows[0].fact.price, 0);
  assert.equal(rows[1].fact.price, null);
  const select = (p) => rows.filter(({ fact }) => admits(fact, p.effectiveFilters));
  const before = inventoryPricePolicy("verified", filters);
  assert.deepEqual(
    select(before).map(({ sku }) => sku),
    ["001"],
  );
  assert.equal(totals(select(before)).value, 0);
  assert.equal(before.exportAllowed, true);
  for (const state of ["pending", "unavailable", "not-authorized"]) {
    const failed = inventoryPricePolicy(state, filters);
    assert.equal(failed.prices, false);
    assert.equal(failed.suspended, true);
    assert.equal(failed.exportAllowed, false);
    assert.equal(totals(select(failed)).physical, 6);
    assert.equal(failed.effectiveFilters.warehouse, "Centro");
    assert.equal(filters.max, "0");
  }
  const clear = inventoryPricePolicy("unavailable", { warehouse: "Centro" });
  assert.equal(clear.suspended, false);
  assert.equal(clear.exportAllowed, true);
  assert.equal(clear.prices, false);
  assert.equal(inventoryPricePolicy("pending", {}).exportAllowed, false);
  assert.equal(inventoryPricePolicy("not-authorized", {}).exportAllowed, true);
  assert.deepEqual(select(inventoryPricePolicy("verified", filters)), select(before));
});

test("Excel retains a verified zero, leaves verified absence blank and omits price columns in stock-only mode", async () => {
  const { inventoryWorkbook } = await import("../lib/inventory-workbook.ts");
  const { xlsxToTable } = await import("../../../packages/domain/src/xlsx.ts");
  const full = inventoryPricePolicy("verified", {});
  const sheet = await xlsxToTable(inventoryWorkbook(rows, full.prices));
  assert.equal(sheet[0].length, 16);
  assert.equal(sheet[1][14], "0");
  assert.equal(sheet[1][15], "0");
  assert.equal(sheet[2][14] ?? "", "");
  const stockOnly = inventoryPricePolicy("unavailable", {});
  assert.equal(stockOnly.exportAllowed, true);
  const stock = await xlsxToTable(inventoryWorkbook(rows, stockOnly.prices));
  assert.equal(stock[0].length, 14);
  assert.equal(stock[1][10], "3");
  assert.equal(stock[2][10], "3");
});
