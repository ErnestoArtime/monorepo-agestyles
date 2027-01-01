import assert from "node:assert/strict";
import { test } from "node:test";
import { cardVariantSummary, confirmedVariantLabels } from "../src/lib/card-variant-labels.ts";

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
