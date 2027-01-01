import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogIndex, levelFact, totals, breakdown, admits } from "../lib/inventory-analysis.ts";
import { inventoryWorkbook } from "../lib/inventory-workbook.ts";
import { xlsxToTable } from "../../../packages/domain/src/xlsx.ts";
const p = {
  id: "p",
  title: "Jeans Lefties Super Skinny gris",
  status: "draft",
  categories: [{ name: "Ropa" }],
  attributes: [{ name: "Marca", values: [{ name: "Lefties" }] }],
  variants: [
    { id: "v", title: "MX 30 / Negro" },
    { id: "b", title: "32" },
  ],
};
const offers = [
  { product_id: "p", variant_id: "v", sku: "001", price: 25, currency_code: "usd" },
  { product_id: "p", variant_id: "b", sku: "002", price: 12.45, currency_code: "usd" },
];
const lookup = catalogIndex([p], offers);
function row(sku, q, r = 0, warehouse = "Centro") {
  const item = { id: sku, sku };
  const { fields } = lookup(item);
  return {
    sku,
    title: p.title,
    fact: levelFact(
      fields,
      {
        location_id: warehouse,
        location: { name: warehouse },
        stocked_quantity: q,
        reserved_quantity: r,
      },
      true,
    ),
  };
}
const rows = [
  row("001", 3, 1),
  row("001", 1, 1, "Sur"),
  row("002", 2),
  row("002", 0),
  row("002", undefined),
  { fact: levelFact(lookup({ id: "z" }).fields, {}) },
];
test("Inventario shows the SKU changed in the sheet, not the one the item was created with", () => {
  const item = { id: "i", sku: "PR3-VC", variants: [{ id: "v", product: { id: "p" } }] };
  const sold = [
    { product_id: "p", variant_id: "v", sku: "PR3-VC", price: 1, currency_code: "usd" },
  ];
  const named = { ...p, variants: [{ id: "v", title: "30", sku: "PR3-XXL" }] };
  assert.equal(catalogIndex([named], sold)(item).sku, "PR3-XXL");
  // Without access to the catalogue the item itself brings its variant.
  const own = { ...item, variants: [{ ...item.variants[0], sku: "PR3-XXL" }] };
  assert.equal(catalogIndex([], [])(own).sku, "PR3-XXL");
  // An item only reached through its offer, and one the sheet never gave a SKU.
  assert.equal(catalogIndex([named], sold)({ id: "j", sku: "PR3-VC" }).sku, "PR3-XXL");
  assert.equal(lookup({ id: "k", sku: "001" }).sku, "001");
});
test("count physical stock once per location and never count unknown as zero", () => {
  assert.deepEqual(totals(rows), {
    physical: 6,
    available: 4,
    reserved: 2,
    products: 1,
    value: 124.9,
    unknown: 2,
    missingWarehouse: 1,
    unpriced: 0,
  });
  assert.deepEqual(
    breakdown(rows, "size").map((g) => [g.name, g.physical, g.unknown]),
    [
      ["30", 4, 0],
      ["32", 2, 1],
      ["Sin talla", 0, 1],
    ],
  );
});
test("combine type, status, exact size, colour, price, brand and warehouse", () => {
  const selected = rows.filter(({ fact }) =>
    admits(fact, {
      kind: "Jeans",
      size: "30",
      brand: "Lefties",
      color: "Negro",
      warehouse: "Centro",
      status: "Borrador",
      min: "24,99",
      max: "25",
      activity: "Con movimientos",
    }),
  );
  assert.equal(selected.length, 1);
  assert.equal(totals(selected).available, 2);
  assert.equal(rows.filter(({ fact }) => admits(fact, { size: "3" })).length, 0);
});
test("linked draft without SKU uses variant price, missing prices are excluded", () => {
  const item = { id: "i", variants: [{ id: "b", title: "32", product: p }] };
  const f = lookup(item).fields;
  assert.equal(f.price, 12.45);
  const other = catalogIndex([p], [])(item).fields;
  assert.equal(totals([{ fact: levelFact(other, { stocked_quantity: 5 }) }]).unpriced, 5);
  assert.equal(admits({ ...other, price: null }, { min: "1" }), false);
  assert.equal(
    catalogIndex([p], [...offers, offers[0]])({ id: "a", sku: "001" }).fields.price,
    null,
  );
});
test("Excel keeps literal SKU and text, omits prices without access", async () => {
  const items = [{ ...rows[0], title: "=2+2 & <x>" }, rows[4]];
  for (const priced of [true, false]) {
    const sheet = await xlsxToTable(inventoryWorkbook(items, priced));
    assert.equal(sheet[1][0], items[0].title);
    assert.equal(sheet[1][1], "001");
    assert.equal(sheet[1][12], "2");
    assert.equal(sheet[0].length, priced ? 16 : 14);
    assert.equal(sheet[1][15], priced ? "75" : undefined);
    assert.equal(sheet[2][10] || "", "");
  }
});
