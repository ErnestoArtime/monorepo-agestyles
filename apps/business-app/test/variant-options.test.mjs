import assert from "node:assert/strict";
import test from "node:test";
import {
  canAddDefaultVariant,
  deriveVariantAxes,
  withListedValues,
  hasEveryCombination,
  hasVariantCombination,
} from "../lib/variant-options.ts";

test("derives sorted option axes and unique values from existing variants", () => {
  const axes = deriveVariantAxes([
    {
      options: [
        { value: "M", option: { title: "Talla" } },
        { value: "Azul", option: { title: "Color" } },
      ],
    },
    {
      options: [
        { value: "S", option: { title: "Talla" } },
        { value: "Azul", option: { title: "Color" } },
      ],
    },
  ]);

  assert.deepEqual(axes, [
    { title: "Color", values: ["Azul"] },
    { title: "Talla", values: ["S", "M"] },
  ]);
});

test("detects an existing combination independent of option order", () => {
  const variants = [
    {
      options: [
        { value: "Azul", option: { title: "Color" } },
        { value: "M", option: { title: "Talla" } },
      ],
    },
  ];

  assert.equal(hasVariantCombination(variants, { Talla: "M", Color: "Azul" }), true);
  assert.equal(hasVariantCombination(variants, { Talla: "S", Color: "Azul" }), false);
});

test("allows one default variant only when a product has no variants", () => {
  assert.equal(canAddDefaultVariant([]), true);
  assert.equal(canAddDefaultVariant([{ options: [] }]), false);
});

test("sizes go from small to large and a full product offers no combination", () => {
  const variants = ["XL", "S", "L", "M"].map((value) => ({
    options: [{ value, option: { title: "Talla" } }],
  }));
  const axes = deriveVariantAxes(variants);
  assert.deepEqual(axes[0].values, ["S", "M", "L", "XL"]);
  assert.equal(hasEveryCombination(variants, axes), true);
  assert.equal(hasEveryCombination(variants.slice(1), axes), false);
});

test("a new size can be one of the list that the product does not sell yet", () => {
  const axes = [{ title: "Talla", values: ["S", "M"] }];
  const lists = [{ title: "Talla", values: ["XS", "S", "M", "L"] }];
  assert.deepEqual(withListedValues(axes, lists), [
    { title: "Talla", values: ["XS", "S", "M", "L"] },
  ]);
  assert.deepEqual(withListedValues(axes, []), axes);
});
