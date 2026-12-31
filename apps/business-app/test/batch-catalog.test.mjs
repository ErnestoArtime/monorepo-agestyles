import test from "node:test";
import assert from "node:assert/strict";
import { catalogPatch } from "../lib/batch-catalog.ts";

const item = {
  direct_edit: true,
  variants: ["M", "L"].map((Talla) => ({
    options: { Talla },
    sku: "keep-" + Talla,
    price: 10,
    stock: 2,
  })),
  specifications: {
    family: { id: "ropa" },
    can_edit: true,
    fields: [{ key: "Color" }, { key: "Tejido" }],
    specifications: { Color: "Azul" },
  },
};
const sizes = {
  action: "sizes",
  list: { id: "short", name: "Bermudas", values: ["S", "M", "L", "XL"] },
};
test("adds only missing sizes and never sends inventory, SKU or prices", () => {
  assert.deepEqual(catalogPatch("x", item, sizes).body, {
    variants: {
      size_list_id: "short",
      add: [
        { title: "S", options: { Talla: "S" } },
        { title: "XL", options: { Talla: "XL" } },
      ],
    },
  });
});
test("uses named size axis and prevents repeating the same operation", () => {
  const product = { variants: [{ options: { Bermudas: "S" } }] };
  const added = catalogPatch("x", product, sizes).body.variants.add;
  assert.equal(added[0].options.Bermudas, "M");
  assert.equal(
    catalogPatch("x", { variants: [...product.variants, ...added] }, sizes),
    "Tallas completas",
  );
});
test("does not invent combinations or convert generic or incompatible variants", () => {
  for (const options of [{}, { Talla: "32" }, { Talla: "M", Color: "Rojo" }, { Color: "M" }])
    assert.equal(typeof catalogPatch("x", { variants: [{ options }] }, sizes), "string");
});
test("brand respects direct editing, review, archive and existing values", () => {
  const change = { action: "brand", brand: { id: "new", name: "Otra" } };
  for (const part of [
    { pending: true },
    { archived: true },
    { direct_edit: false },
    { brand: { id: "old" } },
  ])
    assert.equal(typeof catalogPatch("x", { ...item, ...part }, change), "string");
  assert.deepEqual(catalogPatch("x", item, change).body, { brand_value_id: "new" });
});
test("copy respects source, target family, editable fields and blank mode", () => {
  const change = {
    action: "copy",
    family: "ropa",
    source: "a",
    values: { Color: "Rojo", Tejido: "Algodón", Otro: "X" },
  };
  assert.equal(typeof catalogPatch("a", item, change), "string");
  assert.equal(typeof catalogPatch("b", item, { ...change, family: "otra" }), "string");
  assert.deepEqual(catalogPatch("b", item, change).body, {
    specifications: { Color: "Azul", Tejido: "Algodón" },
  });
  assert.deepEqual(catalogPatch("b", item, { ...change, replace: true }).body, {
    specifications: { Color: "Rojo", Tejido: "Algodón" },
  });
});
