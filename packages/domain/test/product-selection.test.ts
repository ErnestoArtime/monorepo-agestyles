import assert from "node:assert/strict";
import {
  buildSelectionMessage,
  MAX_SELECTION,
  parseSelectionIds,
  photoPrices,
  readPhotoSettings,
  selectionUrl,
} from "../src/product-selection.ts";

// A link keeps only valid ids, in order, once each and up to the limit.
assert.deepEqual(parseSelectionIds("prod_B,prod_A,prod_B,x,<b>,prod_"), ["prod_B", "prod_A"]);
assert.deepEqual(parseSelectionIds(undefined), []);
const many = Array.from({ length: 40 }, (_, index) => `prod_${index}`);
assert.equal(parseSelectionIds(many.join(",")).length, MAX_SELECTION);

const link = selectionUrl("https://tienda.example/", { id: "sel_1", name: "Moda & Más" }, [
  "prod_A",
  "prod_B",
]);
const query = new URL(link).searchParams;
assert.equal(query.get("nombre"), "Moda & Más");
assert.deepEqual(parseSelectionIds(query.get("ids")), ["prod_A", "prod_B"]);

const message = buildSelectionMessage({
  store: "Moda",
  products: many.slice(0, 12).map((title) => ({ title, price: "5 USD" })),
  link,
});
assert.match(message, /^\*Moda\*\n• prod_0 · 5 USD\n/);
assert.match(message, /…y 2 más\n\nMíralos y pídelos aquí: https/);

assert.deepEqual(readPhotoSettings(null), { currency: "both", position: "bottom", name: true });
assert.deepEqual(readPhotoSettings({ currency: "cup", position: "top", name: "false" }), {
  currency: "cup",
  position: "top",
  name: false,
});

// Whole dollars go without cents: on a photo they only take room.
const rates = { rate: 500, rounding: 10 };
assert.deepEqual(photoPrices([{ id: "a", usd: 28 }], rates, "both"), ["28 USD", "14.000 CUP"]);
assert.deepEqual(photoPrices([{ id: "a", usd: 28.5 }], rates, "usd"), ["28,50 USD"]);
const two = [
  { id: "a", usd: 28 },
  { id: "b", usd: 30 },
];
assert.deepEqual(photoPrices(two, rates, "cup"), ["Desde 14.000 CUP"]);
// The store's fixed CUP price wins over the rate, even without a rate.
assert.deepEqual(photoPrices(two, { ...rates, cup_prices: { b: 12000 } }, "cup"), [
  "Desde 12.000 CUP",
]);
assert.deepEqual(
  photoPrices([two[0]!], { rate: null, rounding: 5, cup_prices: { a: 9500 } }, "cup"),
  ["9.500 CUP"],
);
// Without a rate the photo still says a price.
assert.deepEqual(photoPrices(two, { rate: null, rounding: 5 }, "cup"), ["Desde 28 USD"]);
assert.deepEqual(photoPrices([], rates, "both"), []);
console.log("product-selection ok");

for (const option of [
  { key: "talla", label: "L" },
  { key: "color", label: "Azul & gris" },
] as const) {
  const target = new URL(
    selectionUrl("https://tienda.example", { id: "sel_1", name: "Mi tienda" }, many, option),
  );
  assert.equal(target.searchParams.get(option.key), option.label);
  assert.equal(target.searchParams.get("tienda"), "sel_1");
  assert.equal(parseSelectionIds(target.searchParams.get("ids")).length, 30);
}
