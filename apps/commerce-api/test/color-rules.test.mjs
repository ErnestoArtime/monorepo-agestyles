import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COLORS, offeredColors, pickColorList } from "../src/lib/color-rules.ts";

const list = (extra = {}) => ({
  id: "pattr_1",
  name: "Color",
  type: "multi_select",
  is_variant_axis: true,
  values: [],
  ...extra,
});

test("the marked list wins, and one of a single product or without variants is never used", () => {
  const marked = list({ id: "ours", name: "Colores", metadata: { agestyles_codifier: "color" } });
  assert.equal(pickColorList([list(), marked]).id, "ours");
  assert.equal(pickColorList([list()]).id, "pattr_1");
  assert.equal(
    pickColorList([
      list({ product_id: "prod_1" }),
      list({ is_variant_axis: false }),
      list({ name: "Talla" }),
    ]),
    null,
  );
});

test("the usual colours are offered before the list exists; what was turned off is not", () => {
  assert.deepEqual(offeredColors(null), DEFAULT_COLORS);
  assert.deepEqual(offeredColors(list({ is_active: false })), []);
  const colors = offeredColors(
    list({
      values: [
        { id: "1", name: "Black" },
        { id: "2", name: "Multicolor" },
        { id: "3", name: "Rojo", is_active: false },
        { id: "4", name: "Fucsia" },
      ],
    }),
  );
  assert.ok(!colors.includes("Black") && !colors.includes("Rojo"));
  assert.equal(colors.filter((name) => name === "Multicolor").length, 1);
  assert.equal(colors.at(-1), "Fucsia");
});
