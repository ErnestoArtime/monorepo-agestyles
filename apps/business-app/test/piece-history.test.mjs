import assert from "node:assert/strict";
import test from "node:test";
import { pieceHistory } from "../lib/piece-history.ts";
import { chooseValue, optionsName, sortVariants } from "../lib/variant-options.ts";

const at = (day) => `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`;

test("orders and cancellations take their place among the movements", () => {
  const movements = [20, 10].map((day) => ({ id: `m${day}`, created_at: at(day) }));
  const orders = [
    { order_id: "o1", display_id: 7, quantity: 1, created_at: at(12), canceled_at: at(15) },
    { order_id: "o2", display_id: 3, quantity: 2, created_at: at(5), canceled_at: null },
  ];
  const kinds = (options) => pieceHistory(movements, orders, options).map(({ kind }) => kind);
  assert.deepEqual(kinds({ complete: true }), [
    "movement",
    "canceled",
    "order",
    "movement",
    "order",
  ]);
  // There are older movements to load: the order before them waits.
  assert.deepEqual(kinds({ complete: false }), ["movement", "canceled", "order", "movement"]);
  assert.deepEqual(kinds({ complete: true, from: at(14) }), ["movement", "canceled", "movement"]);
});

test("sizes go from small to large and carry their real name", () => {
  const variants = ["L", "S", "M"].map((id) => ({ id, title: id }));
  const options = new Map(variants.map(({ id }) => [id, { Color: "Azul", Talla: id }]));
  assert.deepEqual(
    sortVariants(variants, options).map(({ id }) => id),
    ["S", "M", "L"],
  );
  assert.deepEqual(
    sortVariants(variants, new Map()).map(({ id }) => id),
    ["S", "M", "L"],
  );
  assert.equal(optionsName("M / Azul", { Color: "Azul", Talla: "M" }), "M / Azul");
  assert.equal(optionsName("XL", { Talla: "M" }), "M");
  assert.equal(optionsName("Default", {}), "Default");
});

test("choosing a value drops a later one that would repeat a variant", () => {
  const axes = [
    { title: "Color", values: ["Azul", "Rojo"] },
    { title: "Talla", values: ["S", "M"] },
  ];
  const existing = [
    {
      options: [
        { value: "Rojo", option: { title: "Color" } },
        { value: "S", option: { title: "Talla" } },
      ],
    },
  ];
  const selected = { Color: "Azul", Talla: "S" };
  assert.deepEqual(chooseValue(axes, selected, 0, "Rojo", existing, []), { Color: "Rojo" });
  assert.deepEqual(chooseValue(axes, selected, 1, "M", existing, []), {
    Color: "Azul",
    Talla: "M",
  });
});

test("list sizes sort before truncation, including colour-first titles, without reordering source data", () => {
  const ordered = (titles) =>
    sortVariants(titles.map((title) => ({ id: title, title }))).map((v) => v.title);
  assert.deepEqual(ordered(["34", "31"]), ["31", "34"]);
  assert.deepEqual(ordered(["MX 32", "MX 9", "MX 30"]), ["MX 9", "MX 30", "MX 32"]);
  assert.deepEqual(ordered(["Azul / XL", "Rojo / M", "Negro / S"]), [
    "Negro / S",
    "Rojo / M",
    "Azul / XL",
  ]);
  const source = ["XXL", "M", "S", "XL", "XS", "L"].map((id) => ({ id, title: id }));
  assert.deepEqual(
    sortVariants(source)
      .slice(0, 4)
      .map((v) => v.title),
    ["XS", "S", "M", "L"],
  );
  assert.equal(source[0].title, "XXL");
});
