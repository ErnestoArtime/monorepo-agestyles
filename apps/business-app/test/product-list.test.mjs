import assert from "node:assert/strict";
import { test } from "node:test";
import {
  categoryChoices,
  filterProducts,
  isArchived,
  kindChoices,
  NO_FILTERS,
  optionChoices,
  searchProducts,
  sortProducts,
} from "../lib/product-list.ts";

const ropa = { id: "c1", name: "Ropa" };
const calzado = { id: "c2", name: "Calzado" };
const product = (id, title, variants, categories = [ropa]) => ({
  id,
  title,
  categories,
  variants: variants.map((name, index) => ({
    id: `${id}-${index}`,
    title: name,
    sku: `AS-${id}-${index}`,
  })),
});
const items = [
  product("1", "Pantalón chino", ["S", "M / Azul"]),
  product("2", "Pantalones cortos", ["XL", "M / Azul"]),
  product("3", "Camiseta básica", ["M / Blanco", "L / Blanco"]),
  product("4", "Camiseta con cuello", ["L / Blanco", "32"]),
  product("5", "Tenis blancos", ["Default variant"], [calzado]),
];
const ids = (list) => list.map(({ id }) => id);
const facts = {
  stock: new Map([
    ["1", 0],
    ["2", 2],
    ["3", 9],
  ]),
  prices: new Map([
    ["1", {}],
    ["2", {}],
    ["3", {}],
    ["5", {}],
  ]),
  sales: new Map([["3", "Rebajado"]]),
};

test("the search ignores accents, capitals and the order of the words", () => {
  assert.deepEqual(ids(searchProducts(items, "PANTALON")), ["1", "2"]);
  assert.deepEqual(ids(searchProducts(items, " blanco  camiseta ")), ["3", "4"]);
  assert.deepEqual(ids(searchProducts(items, "calzado")), ["5"]);
  assert.deepEqual(ids(searchProducts(items, "as-4-1")), ["4"]);
  assert.deepEqual(ids(searchProducts(items, "camiseta azul")), []);
  assert.equal(searchProducts(items, "  "), items);
});

test("categories and kinds are counted, singular and plural together", () => {
  assert.deepEqual(categoryChoices(items), [
    { value: "c1", label: "Ropa", count: 4 },
    { value: "c2", label: "Calzado", count: 1 },
  ]);
  assert.deepEqual(
    kindChoices(items).map(({ label, count }) => [label, count]),
    [
      ["Camiseta", 2],
      ["Pantalón", 2],
    ],
  );
  // One kind that is everything separates nothing.
  assert.deepEqual(kindChoices(items.slice(0, 2)), []);
  assert.deepEqual(kindChoices([]), []);
});

test("sizes come in their order, and only what two products share", () => {
  assert.deepEqual(
    optionChoices(items).map(({ label }) => label),
    ["M", "L", "Azul", "Blanco"],
  );
});

test("filters add up, and unknown stock is neither sold out nor low", () => {
  const filter = (change) => ids(filterProducts(items, { ...NO_FILTERS, ...change }, facts));
  assert.deepEqual(filter({}), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(filter({ category: "c1", kind: "pantalon" }), ["1", "2"]);
  assert.deepEqual(filter({ kind: "camiseta", option: "m" }), ["3"]);
  assert.deepEqual(filter({ stock: "out" }), ["1"]);
  assert.deepEqual(filter({ stock: "low" }), ["2"]);
  assert.deepEqual(filter({ stock: "unpriced" }), ["4"]);
  assert.deepEqual(filter({ stock: "sale" }), ["3"]);
  assert.deepEqual(filter({ category: "c2", stock: "out" }), []);
});

test("the newest come first, and what has no price or units goes last", () => {
  const list = [
    { id: "a", title: "Bota", created_at: "2026-12-01T10:00:00Z" },
    { id: "b", title: "Abrigo", created_at: "2026-12-20T10:00:00Z" },
    { id: "c", title: "Gorra" },
  ];
  const facts = {
    prices: new Map([
      ["a", { amount: 5 }],
      ["b", { amount: 30 }],
    ]),
    stock: new Map([
      ["b", 0],
      ["c", 4],
    ]),
  };
  const ids = (sort) =>
    sortProducts(list, sort, facts)
      .map(({ id }) => id)
      .join("");
  assert.deepEqual(["new", "name", "price", "stock"].map(ids), ["bac", "bac", "abc", "bca"]);
});

test("an archived product is a draft with its mark; publishing it takes it out", () => {
  const metadata = { agestyles_archived_at: "2026-12-29T00:00:00Z" };
  assert.equal(isArchived({ status: "draft", metadata }), true);
  assert.equal(isArchived({ status: "published", metadata }), false);
  assert.equal(isArchived({ status: "draft", metadata: { agestyles_archived_at: "" } }), false);
});
