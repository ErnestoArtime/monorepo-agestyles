import assert from "node:assert/strict";
import test from "node:test";
import { localSizes, sizePlan } from "../src/lib/variant-size-list.ts";
const list = {
  id: "shirts",
  is_active: true,
  is_variant_axis: true,
  metadata: { agestyles_codifier: "size" },
  values: [{ name: "L" }, { name: "M" }, { name: "XS", is_active: false }],
};
test("local garment axis gets only distinct new sizes", () => {
  assert.deepEqual(localSizes(list, ["L"], ["M", "L", "M"]), [{ value: "M" }]);
});
test("rejects foreign, inactive and incompatible lists or sizes", () => {
  for (const patch of [
    { product_id: "other" },
    { is_active: false },
    { is_variant_axis: false },
    { metadata: {} },
  ])
    assert.equal(localSizes({ ...list, ...patch }, ["L"], ["M"]), null);
  assert.equal(localSizes(list, ["L"], ["XS"]), null);
  assert.equal(localSizes(list, ["42"], ["M"]), null);
});

const shorts = {
  ...list,
  id: "shorts",
  name: "Talla de shorts",
  product_option_id: "opt",
  values: [
    { id: "m", name: "M" },
    { id: "l", name: "L" },
    { id: "xs", name: "XS", is_active: false },
  ],
};
const bare = [{ id: "o", title: "__default__" }];
const size = (value) => ({ options: { "Talla de shorts": value } });

test("a product created without sizes takes them from the chosen list", () => {
  assert.deepEqual(sizePlan(bare, [], shorts, [], [size("M"), size("L")]), {
    list_id: "shorts",
    list_option_id: "opt",
    value_ids: ["m", "l"],
    default_option_ids: ["o"],
  });
  // The one it had keeps its id, with the size the person said.
  const plan = sizePlan(bare, [{ id: "v" }], shorts, [{ id: "v", ...size("M") }], [size("L")]);
  assert.deepEqual(plan.variant, {
    id: "v",
    options: { __default__: "__default__", "Talla de shorts": "M" },
  });
  assert.deepEqual(plan.value_ids, ["m", "l"]);
});

test("sizes are not guessed, invented nor given twice", () => {
  assert.equal(sizePlan([{ id: "o", title: "Talla" }], [], shorts, [], [size("M")]), null);
  assert.equal(sizePlan(bare, [], shorts, [], [{ title: "Única" }]), null);
  for (const [variants, chosen, update, add, message] of [
    [[{ id: "v" }], shorts, [], [size("L")], /qué talla es/],
    [[], shorts, [], [size("XS")], /Elige una talla/],
    [[], shorts, [], [{ options: { Talla: "M" } }], /Elige una talla/],
    [[], { ...shorts, product_id: "p" }, [], [size("M")], /tipo de talla/],
    [[{ id: "v" }, { id: "w" }], shorts, [], [size("L")], /varias variantes/],
  ])
    assert.throws(() => sizePlan(bare, variants, chosen, update, add), message);
});
