import assert from "node:assert/strict";
import test from "node:test";
import { initialSelection, soldOutValues } from "../src/lib/initial-variant.ts";

const variant = (id: string, size: string, color = "Azul") => ({
  id,
  options: [
    { option_id: "talla", value: size },
    { option_id: "color", value: color },
  ],
});
const variants = [variant("S", "S"), variant("M", "M"), variant("L", "L")];
const offers = [
  { variant_id: "S", in_stock: false, inventory_quantity: 0 },
  { variant_id: "M", in_stock: true, inventory_quantity: 1 },
  { variant_id: "L", in_stock: true, inventory_quantity: 2 },
];

test("the buyer chooses the size; an option with one value comes chosen", () => {
  assert.deepEqual(initialSelection(variants, offers), { color: "Azul" });
  assert.deepEqual(initialSelection(variants, null), { color: "Azul" });
});

test("the variant asked for wins, even if it is sold out", () => {
  assert.deepEqual(initialSelection(variants, offers, "S"), { talla: "S", color: "Azul" });
});

test("a single variant or a sold-out product opens complete", () => {
  assert.deepEqual(initialSelection([variants[1]], offers), { talla: "M", color: "Azul" });
  assert.deepEqual(initialSelection(variants, []), { talla: "S", color: "Azul" });
  assert.deepEqual(initialSelection([], []), {});
});

test("sold-out values depend on what is already chosen", () => {
  assert.deepEqual([...soldOutValues(variants, offers, "talla", {})], ["S"]);
  const both = [...variants, variant("SR", "S", "Rojo")];
  const more = [...offers, { variant_id: "SR", in_stock: true, inventory_quantity: 3 }];
  assert.deepEqual([...soldOutValues(both, more, "talla", {})], []);
  assert.deepEqual([...soldOutValues(both, more, "talla", { color: "Azul" })], ["S"]);
  assert.deepEqual([...soldOutValues(both, null, "talla", {})], []);
});
