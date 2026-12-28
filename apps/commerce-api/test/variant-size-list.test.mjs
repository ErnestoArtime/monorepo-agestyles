import assert from "node:assert/strict";
import test from "node:test";
import { localSizes } from "../src/lib/variant-size-list.ts";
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
