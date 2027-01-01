import assert from "node:assert/strict";
import test from "node:test";
import {
  addedProblem,
  costProblem,
  costRows,
  hasEdits,
  isDefaultVariant,
  productEditBody,
  profit,
  saleProblem,
  saleRows,
} from "../lib/product-edit.ts";

const item = {
  id: "p",
  title: "Camiseta",
  description: null,
  variants: [
    { id: "a", title: "S", sku: "S1" },
    { id: "b", title: "M", sku: null },
  ],
};
const edit = (patch) => ({
  title: "Camiseta",
  description: "",
  media: {},
  drafts: {},
  removed: [],
  added: [],
  ...patch,
});

test("opening and closing the editor changes nothing", () => {
  assert.equal(hasEdits(item, edit({ drafts: { a: { title: "S ", sku: "S1" } } })), false);
});

test("every block leaves in one request with only what changed", () => {
  assert.deepEqual(
    productEditBody(
      item,
      edit({
        title: " Camiseta deportiva ",
        media: { thumbnail: "x" },
        drafts: { a: { title: "S", sku: "" }, b: { title: "Mediana", sku: "" } },
        removed: ["b"],
        added: [{ title: "L", options: { Talla: "L" } }],
        specifications: { Género: "Hombre" },
      }),
    ),
    {
      thumbnail: "x",
      title: "Camiseta deportiva",
      variants: {
        update: [{ id: "a", sku: null }],
        add: [{ title: "L", options: { Talla: "L" } }],
        remove: ["b"],
      },
      specifications: { Género: "Hombre" },
    },
  );
});

test("a product without options shows its variant as the only one", () => {
  assert.equal(isDefaultVariant({ title: "Default" }), true);
  assert.equal(isDefaultVariant({ title: "S" }), false);
});

const known = [
  { variant_id: "a", price: 12.5, available: 4 },
  { variant_id: "b", price: null, available: null },
];

test("prices and first stock leave only when they changed", () => {
  const same = edit({ sale: { a: { price: "12,5", stock: "" } } });
  assert.deepEqual(saleRows(item, same, known), []);
  const changed = edit({
    sale: { a: { price: "13", stock: "99" }, b: { price: "7,50", stock: "3" } },
  });
  // «a» already has inventory: its stock goes through Movimientos.
  assert.deepEqual(saleRows(item, changed, known), [
    { variant_id: "a", price: 13 },
    { variant_id: "b", price: 7.5, stock: 3 },
  ]);
  assert.deepEqual(saleRows(item, { ...changed, removed: ["a", "b"] }, known), []);
});

test("a wrong price or stock is explained before sending", () => {
  assert.equal(saleProblem([{ variant_id: "a", price: 13 }]), null);
  for (const price of [0, NaN, -1, 1.999, Infinity, 1e-10, 1000001])
    assert.match(saleProblem([{ variant_id: "a", price }]), /precio/);
  assert.match(saleProblem([{ variant_id: "a", price: 1, stock: 1.5 }]), /existencias/);
  assert.match(saleProblem([{ variant_id: "a", price: 1, stock: 100001 }]), /existencias/);
});

test("the size list identifies the batch without changing the product option name", () => {
  const row = { title: "L", options: { Talla: "L" } };
  assert.deepEqual(productEditBody(item, edit({ added: [{ ...row, sizeListId: "shirt" }] })), {
    variants: { size_list_id: "shirt", add: [row] },
  });
});

test("a new variant takes its price and first units in the same request", () => {
  const added = [
    { title: "L", options: { Talla: "L" }, sizeListId: "list", price: "12,50", stock: "3" },
    { title: "XL", options: { Talla: "XL" }, sizeListId: "list", price: "", stock: "" },
  ];
  assert.equal(addedProblem(added), null);
  assert.deepEqual(productEditBody(item, edit({ added })).variants.add, [
    { title: "L", options: { Talla: "L" }, price: 12.5, stock: 3 },
    { title: "XL", options: { Talla: "XL" } },
  ]);
  assert.match(addedProblem([{ title: "L", stock: "3" }]), /precio de «L»/);
  assert.match(addedProblem([{ title: "L", price: "0" }]), /^L: escribe un precio/);
  assert.match(addedProblem([{ title: "L", price: "5", stock: "1,5" }]), /^L: las existencias/);
});

test("another size travels as an option, not as a name", () => {
  const drafts = { b: { title: "M", sku: "", options: { Talla: "XL" }, sizeListId: "list" } };
  assert.deepEqual(productEditBody(item, edit({ drafts })), {
    variants: { size_list_id: "list", update: [{ id: "b", options: { Talla: "XL" } }] },
  });
  assert.deepEqual(productEditBody(item, edit({ drafts, removed: ["b"] })), {
    variants: { remove: ["b"] },
  });
});

test("what it cost is saved, corrected and removed, and says what is earned", () => {
  const known = [{ variant_id: "a", amount: 4.5 }];
  const rows = (costs) => costRows(item, edit({ costs }), known);
  assert.deepEqual(rows({ a: "4,5" }), []);
  assert.deepEqual(rows({ a: "", b: "3,25" }), [
    { variant_id: "a", amount: null },
    { variant_id: "b", amount: 3.25 },
  ]);
  assert.equal(costProblem(rows({ a: "0" })), null);
  assert.match(costProblem(rows({ a: "1,234" })), /Te costó/);
  assert.match(costProblem(rows({ a: "algo" })), /Te costó/);
  assert.deepEqual(profit("10", "7,5"), { amount: 2.5, percent: 25 });
  assert.deepEqual(profit(5, 8), { amount: -3, percent: -60 });
  assert.equal(profit("", "3"), null);
  assert.equal(profit(5, null), null);
});

test("units travel with the first price only; later they are an entry of their own", () => {
  const stocks = (known) =>
    saleRows(item, edit({ sale: { a: { price: "9", stock: "4" } } }), known).map((r) => r.stock);
  assert.deepEqual(stocks([{ variant_id: "a", price: null, available: null }]), [4]);
  assert.deepEqual(stocks([{ variant_id: "a", price: 5, available: null }]), [undefined]);
  assert.deepEqual(stocks([{ variant_id: "a", price: null, available: 0 }]), [undefined]);
});

test("selected sizes are saved in one request with a single size list", () => {
  const rows = [
    { title: "M", options: { Talla: "M" }, sku: "REF-M" },
    { title: "L", options: { Talla: "L" } },
    { title: "XL", options: { Talla: "XL" } },
  ];
  const added = rows.map((row) => ({ ...row, sizeListId: "shirt" }));
  assert.deepEqual(productEditBody(item, edit({ added })), {
    variants: { size_list_id: "shirt", add: rows },
  });
});
