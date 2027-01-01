import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(/^\.\/(color-rules|product-sale-rules)$/.test(name) ? `${name}.ts` : name, context),
});
const { checkNewSales, splitRepeated, unsavedSales } =
  await import("../src/lib/new-product-rules.ts");
hooks.deregister();

const add = [
  { title: "M / Azul", options: { Color: "Azul", Talla: "M" }, price: 12.5, stock: 3 },
  { title: "L / Azul", options: { Color: "Azul", Talla: "L" }, sku: "L1", price: 13 },
];
const sales = checkNewSales(add.map(({ title, price, stock }) => ({ title, price, stock })));
const old = { id: "s", title: "S / Azul", options: { Talla: "S", Color: "Azul" } };
const created = { id: "m", title: "M / Azul", options: { Talla: "M", Color: "Azul" } };
const bare = add.map(({ price: _price, stock: _stock, ...variant }) => variant);

test("the first time everything is added, without its price inside the variant", () => {
  assert.deepEqual(splitRepeated(add, sales, [old], []), { add: bare, sales: [] });
});

test("sent again, what was created is only priced and what was priced is left alone", () => {
  const unpriced = [{ variant_id: "m", price: null, available: null }];
  assert.deepEqual(splitRepeated(add, sales, [old, created], unpriced), {
    add: [bare[1]],
    sales: [{ variant_id: "m", price: 12.5, stock: 3 }],
  });
  // One added without a price has nothing left to do.
  const plain = { title: "S / Azul", options: old.options };
  assert.deepEqual(splitRepeated([plain, ...add], sales, [old, created], unpriced).add, [bare[1]]);
  const priced = [{ variant_id: "m", price: 12.5, available: 3 }];
  assert.deepEqual(splitRepeated(add, sales, [old, created], priced), {
    add: [bare[1]],
    sales: [],
  });
});

test("a real duplicate still reaches the rule that refuses it", () => {
  const other = [{ variant_id: "m", price: 12.5, available: 9 }];
  assert.deepEqual(splitRepeated(add, sales, [old, created], other).add, bare);
  assert.deepEqual(splitRepeated([{ title: "M / Azul" }], [], [created], []).add.length, 1);
});

test("first units already written are not sent twice", () => {
  const rows = [
    { variant_id: "a", price: 5, stock: 2 },
    { variant_id: "b", price: 6 },
  ];
  assert.deepEqual(unsavedSales(rows, [{ variant_id: "a", price: 5, available: 2 }]), [rows[1]]);
  assert.deepEqual(unsavedSales(rows, [{ variant_id: "a", price: null, available: null }]), rows);
});
