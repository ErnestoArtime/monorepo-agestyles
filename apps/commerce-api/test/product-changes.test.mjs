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
          images: [{ url: "a" }, { url: "b" }],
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

const sized = {
  id: "prod_2",
  title: "Camiseta",
  categories: [{ id: "c1", name: "Audio" }],
  images: [{ url: "a" }, { url: "b" }],
  variants: ["M", "L"].map((size) => ({
    id: size,
    title: `${size} / Azul`,
    options: [
      { value: size, option: { title: "Talla" } },
      { value: "Azul", option: { title: "Color" } },
    ],
  })),
};

test("correcting a size changes the option buyers choose, and its title follows", () => {
  const [action] = productChangeActions(
    sized,
    edit({ update: [{ id: "M", options: { Talla: "XL", Color: "Azul" } }] }),
  );
  assert.deepEqual(action.details, {
    variant_id: "M",
    fields: { options: { Talla: "XL", Color: "Azul" }, title: "XL / Azul" },
    previous_fields: { options: { Talla: "M", Color: "Azul" }, title: "M / Azul" },
  });
  // A title that says another size is mended from its real one.
  const wrong = { ...sized, variants: [{ ...sized.variants[0], title: "XL" }] };
  const [mend] = productChangeActions(
    wrong,
    edit({ update: [{ id: "M", options: { Talla: "M", Color: "Azul" } }] }),
  );
  assert.equal(mend.details.fields.options, undefined);
  assert.equal(mend.details.fields.title, "Azul / M");
});

test("a size is not renamed, repeated nor left half chosen", () => {
  for (const [patch, message] of [
    [{ update: [{ id: "M", title: "XL" }] }, /Cambiar talla/],
    [{ update: [{ id: "M", options: { Talla: "XL" } }] }, /cada opción/],
    [{ update: [{ id: "M", options: { Talla: "L", Color: "Azul" } }] }, /Ya hay una variante/],
    [{ add: [{ title: "L", options: { Talla: "L", Color: "Azul" } }] }, /Ya hay una variante/],
    [{ remove: ["M", "L"] }, /última variante/],
  ])
    assert.throws(() => productChangeActions(sized, edit(patch)), message);
  // The place of one that leaves is free.
  assert.equal(
    productChangeActions(
      sized,
      edit({ remove: ["L"], update: [{ id: "M", options: { Talla: "L", Color: "Azul" } }] }),
    ).length,
    2,
  );
});

test("the category and the order of the photos are changes too", () => {
  const category = (id) => ({ product: { category: { id, name: "Camisetas" } } });
  assert.deepEqual(productChangeActions(sized, edit(category("c1"))), []);
  const [action] = productChangeActions(sized, edit(category("c2")));
  assert.deepEqual(
    [action.details.field, action.details.value, action.details.before, action.details.after],
    ["categories", [{ id: "c2" }], "Audio", "Camisetas"],
  );
  const [photos] = productChangeActions(
    sized,
    edit({ product: { images: [{ url: "b" }, { url: "a" }] } }),
  );
  assert.equal(photos.details.field, "images");
});
