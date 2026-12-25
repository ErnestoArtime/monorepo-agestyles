import assert from "node:assert/strict";
import test from "node:test";
import { withSubcategories } from "../src/lib/subcategories.ts";

const tree = [
  {
    id: "moda",
    ids: ["moda", "hombre", "mujer", "vestidos"],
    children: [
      { id: "hombre", ids: ["hombre"] },
      { id: "mujer", ids: ["mujer", "vestidos"] },
    ],
  },
  { id: "papel", ids: ["papel"], children: [] },
];

test("a main category includes its subcategories and stays first", () => {
  assert.deepEqual(withSubcategories(["moda"], tree), ["moda", "hombre", "mujer", "vestidos"]);
  assert.deepEqual(withSubcategories(["mujer"], tree), ["mujer", "vestidos"]);
});

test("nothing is repeated or lost", () => {
  assert.deepEqual(withSubcategories(["moda", "hombre", "mujer", "vestidos"], tree).length, 4);
  assert.deepEqual(withSubcategories(["papel"], tree), ["papel"]);
  assert.deepEqual(withSubcategories(["otra"], tree), ["otra"]);
  assert.deepEqual(withSubcategories(["moda"], []), ["moda"]);
});
