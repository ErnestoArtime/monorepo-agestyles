import assert from "node:assert/strict";
import test from "node:test";
import {
  canAddDefaultVariant,
  canGetSizes,
  deriveVariantAxes,
  remainingValues,
  selectedSizeVariants,
  sizeChoices,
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

test("AS-P24-003 shows the compatible size list and excludes L and a staged M", () => {
  const shirt = { id: "shirt", name: "Talla de camiseta", values: ["S", "M", "L"] };
  assert.deepEqual(sizeChoices(["L"], [shirt, { id: "pants", name: "Pantalón", values: ["32"] }]), [
    shirt,
  ]);
  const axes = [{ title: "Talla", values: shirt.values }];
  const current = [{ options: [{ option: { title: "Talla" }, value: "L" }] }];
  assert.deepEqual(remainingValues(axes, 0, {}, current, []), ["S", "M"]);
  assert.deepEqual(remainingValues(axes, 0, {}, current, [{ options: { Talla: "M" } }]), ["S"]);
});
test("a size already used in another color remains available", () => {
  const axes = [
    { title: "Color", values: ["Azul", "Rojo"] },
    { title: "Talla", values: ["S", "M"] },
  ];
  const staged = [
    { options: { Color: "Azul", Talla: "S" } },
    { options: { Color: "Azul", Talla: "M" } },
  ];
  assert.deepEqual(remainingValues(axes, 0, {}, [], staged), ["Rojo"]);
  assert.deepEqual(remainingValues(axes, 1, { Color: "Rojo" }, [], staged), ["S", "M"]);
});

test("a product created without sizes can get them with one variant at most", () => {
  const bare = { options: [{ value: "__default__", option: { title: "__default__" } }] };
  assert.equal(canGetSizes([]), true);
  assert.equal(canGetSizes([bare]), true);
  assert.equal(canGetSizes([bare, bare]), false);
  assert.equal(canGetSizes([{ options: [{ value: "M", option: { title: "Talla" } }] }]), false);
});

test("several sizes use list order, separate optional SKUs and skip taken sizes", () => {
  const axis = { title: "Talla", values: ["XS", "S", "M", "L", "XL"] };
  const available = remainingValues(
    [axis],
    0,
    {},
    [{ options: [{ option: { title: "Talla" }, value: "XL" }] }],
    [{ options: { Talla: "M" } }],
  );
  assert.deepEqual(
    selectedSizeVariants(
      [axis],
      axis,
      available,
      {},
      ["L", "S", "M", "XL", "S"],
      { S: " ref-S ", L: " " },
      "shirt",
    ),
    [
      { title: "S", options: { Talla: "S" }, sku: "ref-S", sizeListId: "shirt" },
      { title: "L", options: { Talla: "L" }, sizeListId: "shirt" },
    ],
  );
});
test("multiple sizes respect the chosen colour and the size assigned to an existing piece", () => {
  const size = { title: "Talla de jeans", values: ["30", "31", "32"] },
    color = { title: "Color", values: ["Azul", "Negro"] };
  const options = { Color: "Azul" };
  const available = remainingValues(
    [color, size],
    1,
    options,
    [],
    [
      { options: { Color: "Azul", "Talla de jeans": "31" } },
      { options: { Color: "Negro", "Talla de jeans": "32" } },
    ],
  );
  assert.deepEqual(
    selectedSizeVariants([size, color], size, available, options, ["32", "31", "30"], {}).map(
      (v) => v.title,
    ),
    ["30 / Azul", "32 / Azul"],
  );
  assert.deepEqual(
    selectedSizeVariants(
      [size],
      size,
      remainingValues([size], 0, {}, [], [{ options: { "Talla de jeans": "30" } }]),
      {},
      ["30"],
      {},
    ),
    [],
  );
});
