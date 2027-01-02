import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cardVariantSummary,
  confirmedVariantLabels,
  inSizeOrder,
} from "../src/lib/card-variant-labels.ts";

test("muestra tallas reales y compactas sin repetir etiquetas", () => {
  assert.equal(cardVariantSummary(["XL", "S", "M", "M"]), "Tallas: S · M · XL");
  assert.equal(cardVariantSummary(["45", "42", "43"]), "Tallas: 42 · 43 · 45");
  assert.equal(cardVariantSummary(["S", "M", "L", "XL", "XXL"]), "Tallas: S · M · L · XL · XXL");
  assert.equal(
    cardVariantSummary(["38", "39", "40", "41", "42", "43", "44", "45", "46"]),
    "Tallas: 38 · 39 · 40 · 41 · 42 · 43 · 44 · 45 +1",
  );
  assert.equal(cardVariantSummary(["Azul / M", "Rojo / L"]), "Disponibles: Azul / M · Rojo / L");
});

test("no inventa opciones ni muestra etiquetas internas", () => {
  for (const input of [null, undefined, [], ["Default", "Default variant", "Única"], "M"]) {
    assert.equal(cardVariantSummary(input), null);
  }
});

test("favoritos identifican la variante por id y exigen stock y precio confirmados", () => {
  const variants = [
    { id: "s", title: "S" },
    { id: "m", title: "M" },
    { id: "l", title: "L" },
  ];
  const offer = (variant_id: string, in_stock?: boolean, amount?: number) => ({
    variant_id,
    in_stock,
    ...(amount === undefined
      ? {}
      : { calculated_price: { calculated_amount: amount, currency_code: "usd" } }),
  });
  assert.deepEqual(
    confirmedVariantLabels(variants, [
      offer("s", true, 8),
      offer("m", false, 8),
      offer("l", undefined, 8),
      offer("l", true),
    ]),
    ["S"],
  );
});

test("la ficha ordena tallas y medidas, y respeta el orden de lo demás", () => {
  const order = (...values: string[]) => inSizeOrder(values, (value) => value);
  assert.deepEqual(order("L", "M", "S"), ["S", "M", "L"]);
  assert.deepEqual(order("34", "31"), ["31", "34"]);
  assert.deepEqual(order("1 kg", "250 g", "500 g"), ["250 g", "500 g", "1 kg"]);
  assert.deepEqual(order("38-39", "36-37"), ["36-37", "38-39"]);
  assert.deepEqual(order("Rojo", "Azul"), ["Rojo", "Azul"]);
  assert.deepEqual(order("1 kg", "500 ml"), ["1 kg", "500 ml"]);
});

test("ordena colores y etiquetas con acentos y números de forma estable", () => {
  const values = ["Café 10", "Café 2", "Café 1", "Ámbar", "ámbar", "Verde", "Rojo", "Azul"];
  assert.equal(cardVariantSummary(values), "Disponibles: ámbar · Azul · Café 1 · Café 2 +3");
  assert.equal(
    cardVariantSummary(["Azul 10", "Azul 2", "Azul 1"]),
    "Disponibles: Azul 1 · Azul 2 · Azul 10",
  );
});
