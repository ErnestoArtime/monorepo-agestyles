import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { stillSold } = await import("../src/lib/storefront-catalog.ts");

test("filters only offer sizes and colors that can still be bought", () => {
  const variants = [
    { id: "a", title: "M / Azul" },
    { id: "b", title: "L / Azul" },
    { id: "c", title: "XL / Rojo" },
  ];
  const available = new Set(["b"]);
  assert.deepEqual(stillSold(["M", "L", "XL"], variants, available), ["L"]);
  assert.deepEqual(stillSold(["Azul", "Rojo"], variants, available), ["Azul"]);
  // A characteristic of the whole product, that no variant names, says nothing about stock.
  assert.deepEqual(stillSold(["Blanco"], variants, available), ["Blanco"]);
});
