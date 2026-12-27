import assert from "node:assert/strict";
import test from "node:test";
import { productChangeActions } from "../src/lib/product-changes.ts";

const current = {
  id: "prod_1",
  title: "Camiseta",
  description: null,
  thumbnail: "a",
  images: [
    { id: "i1", url: "a" },
    { id: "i2", url: "b" },
  ],
  variants: [
    { id: "v1", title: "S", sku: null },
    { id: "v2", title: "M", sku: "M1" },
  ],
};
const edit = (patch) => ({ product: {}, update: [], add: [], remove: [], ...patch });

test("an untouched sheet produces no request", () => {
  assert.deepEqual(
    productChangeActions(
      current,
      edit({
        product: {
          title: "Camiseta",
          description: "",
          thumbnail: "a",
          images: [{ url: "b" }, { url: "a" }],
        },
        update: [{ id: "v1", title: "S", sku: null }],
      }),
    ),
    [],
  );
});

test("details, photos and variants travel together", () => {
  const actions = productChangeActions(
    current,
    edit({
      product: { title: "Camiseta deportiva", images: [{ id: "i1", url: "a" }] },
      update: [{ id: "v2", sku: null }],
      add: [{ title: "L", options: { Talla: "L" } }],
      remove: ["v1"],
    }),
  );
  assert.deepEqual(
    actions.map(({ action, details }) => [
      action,
      details.field ?? details.variant_id ?? details.variant.title,
    ]),
    [
      ["UPDATE", "title"],
      ["UPDATE", "images"],
      ["VARIANT_REMOVE", "v1"],
      ["VARIANT_UPDATE", "v2"],
      ["VARIANT_ADD", "L"],
    ],
  );
  assert.deepEqual(actions[3].details.previous_fields, { sku: "M1" });
  assert(actions.every((action) => action.product_id === "prod_1"));
});

test("a removed variant is not also updated, and foreign variants are refused", () => {
  const both = productChangeActions(
    current,
    edit({ update: [{ id: "v1", title: "XS" }], remove: ["v1"] }),
  );
  assert.deepEqual(
    both.map(({ action }) => action),
    ["VARIANT_REMOVE"],
  );
  for (const patch of [{ update: [{ id: "x", title: "S" }] }, { remove: ["x"] }])
    assert.throws(() => productChangeActions(current, edit(patch)), /no pertenece/);
});
