import assert from "node:assert/strict";
import { colorPhotoIndex, guideFor, payingLine, receivingLine } from "../src/product-page.ts";

const store = {
  seller_id: "sel_1",
  delivery: true,
  delivery_price: 3,
  delivery_note: null,
  pickup: true,
  pickup_area: "Playa" as string | null,
  pays: { cash: true, transfer: false },
  size_guides: [],
};
assert.equal(receivingLine(store), "Domicilio o recogida en Playa");
assert.equal(receivingLine({ ...store, pickup: false }), "A domicilio");
assert.equal(receivingLine({ ...store, delivery: false, pickup_area: null }), "Solo recogida");
assert.equal(receivingLine({ ...store, delivery: false, pickup: false }), null);
assert.equal(payingLine(store), "Pagas al acordarlo con la tienda, en efectivo.");
assert.match(
  payingLine({ ...store, pays: { cash: false, transfer: false } }),
  /efectivo o transfer/,
);

const shoes = { size_type: "Talla de calzado", text: "36", photo: null };
const all = { size_type: null, text: "S", photo: null };
assert.equal(guideFor([all, shoes], "talla de Calzado"), shoes);
assert.equal(guideFor([all, shoes], "Talla"), all);
assert.equal(guideFor([shoes], "Talla"), null);
assert.equal(guideFor([all], "Color"), null);

assert.equal(colorPhotoIndex(["a", "b", "c"], { b: "Azul", c: "azul" }, ["M", "AZUL"]), 1);
assert.equal(colorPhotoIndex(["a"], undefined, ["Azul"]), -1);
console.log("product-page: ok");
