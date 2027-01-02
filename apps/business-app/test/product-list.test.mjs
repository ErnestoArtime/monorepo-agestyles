import assert from "node:assert/strict";
import { test } from "node:test";
import {
  categoryChoices,
  chooseGroup,
  filterProducts,
  isArchived,
  kindChoices,
  NO_FILTERS,
  optionChoices,
  searchProducts,
  shareOption,
  sharePrice,
  sheetChoices,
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

test("the sheet only offers what is among the products already filtered", () => {
  const sheet = (change, query = "", inStatus = () => true) =>
    sheetChoices(items, { ...NO_FILTERS, ...change }, query, facts, inStatus);
  const shown = (choices) => choices.map(({ label, count }) => `${label} ${count}`);
  assert.deepEqual(shown(sheet({ kind: "pantalon" }).options), ["S 1", "M 2", "XL 1", "Azul 2"]);
  assert.deepEqual(shown(sheet({ kind: "pantalon" }).stock), ["Agotados 1", "Quedan 2 o menos 1"]);
  assert.deepEqual(shown(sheet({}, "camiseta").options), ["M 1", "L 2", "32 1", "Blanco 2"]);
  assert.deepEqual(shown(sheet({ category: "c2" }).options), []);
  // Choosing a size leaves the others there, and narrows the numbers of the stock.
  const large = sheet({ kind: "camiseta", option: "l" });
  assert.equal(large.options.length, 4);
  assert.deepEqual(shown(large.stock), ["Sin precio 1", "Con rebaja 1"]);
  assert.deepEqual(shown(sheet({}, "", ({ id }) => id === "2").stock), ["Quedan 2 o menos 1"]);
  // What is chosen can always be removed, also when nothing has it.
  assert.deepEqual(shown(sheet({ category: "c2", option: "xl" }).options), ["XL 0"]);
});

test("another kind keeps the size only if some of its products have it", () => {
  const chosen = { ...NO_FILTERS, option: "m" };
  const pick = (from, kind) => chooseGroup(items, from, { category: null, kind }, facts).option;
  assert.equal(pick(chosen, "pantalon"), "m");
  assert.equal(pick({ ...chosen, option: "32" }, "pantalon"), null);
});

test("pullover and Cuban spellings find camisetas without confusing L and XL", () => {
  for (const q of ["pullover", "pulóver", "pullovers", "pulóveres", "camisetas"])
    assert.deepEqual(
      searchProducts(items.slice(0, 4), q).map((p) => p.id),
      ["3", "4"],
    );
  assert.deepEqual(
    searchProducts(
      [product("a", "Pullover", ["XL"]), product("b", "Camiseta", ["L"])],
      "pullover talla L",
    ).map((p) => p.id),
    ["b"],
  );
});

test("an L selection uses only L prices of published products", () => {
  const shirt = {
    ...product("shirt", "Pulóver", ["XL", "L / Azul", "L / Rojo"]),
    status: "published",
  };
  const prices = new Map([["shirt-0", { amount: 4, from: false }]]);
  assert.deepEqual(shareOption([shirt], "l", "pullover"), { key: "talla", label: "L" });
  assert.deepEqual(shareOption([shirt], null, "pullover L"), { key: "talla", label: "L" });
  assert.deepEqual(shareOption([shirt], "azul", ""), { key: "color", label: "Azul" });
  assert.equal(sharePrice(shirt, prices, "L"), undefined);
  prices.set("shirt-1", { amount: 8, from: false });
  assert.deepEqual(sharePrice(shirt, prices, "L"), { amount: 8, from: false });
  prices.set("shirt-2", { amount: 10, from: false });
  assert.deepEqual(sharePrice(shirt, prices, "L"), { amount: 8, from: true });
  assert.equal(sharePrice({ ...shirt, status: "draft" }, prices, "L"), undefined);
});

test("ordering retains the locale comparator, numeric labels, ties and missing values", () => {
  const titles = [
    "Pantalón 10",
    "Pantalon 2",
    "Pantalón 2",
    "Ñandú",
    "Nandu",
    "Árbol",
    "árbol",
    "",
    undefined,
    "Pantalón 2",
  ];
  const list = titles.map((title, index) => ({
    id: String(index),
    title,
    created_at: index % 2 ? "2026-12-25" : "2026-12-26",
  }));
  const facts = {
    stock: new Map(list.filter((_, i) => i % 2).map((item, i) => [item.id, i % 2])),
    prices: new Map(list.filter((_, i) => i % 3).map((item, i) => [item.id, { amount: i % 2 }])),
  };
  const compare = (a, b) => (a.title ?? "").localeCompare(b.title ?? "", "es", { numeric: true });
  for (const sort of ["name", "new", "price", "stock"]) {
    const rank = (item) =>
      (sort === "price" ? facts.prices.get(item.id)?.amount : facts.stock.get(item.id)) ?? Infinity;
    const expected = [...list].sort((a, b) => {
      if (sort === "name") return compare(a, b);
      if (sort === "new") return b.created_at.localeCompare(a.created_at) || compare(a, b);
      const left = rank(a);
      const right = rank(b);
      return left === right ? compare(a, b) : left - right;
    });
    assert.deepEqual(sortProducts(list, sort, facts), expected);
  }
});
