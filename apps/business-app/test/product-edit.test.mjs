import assert from "node:assert/strict";
import test from "node:test";
import { hasEdits, isDefaultVariant, productEditBody } from "../lib/product-edit.ts";

const item = {
  id: "p",
  title: "Camiseta",
  description: null,
  variants: [
    { id: "a", title: "S", sku: "S1" },
    { id: "b", title: "M", sku: null },
  ],
};
const edit = (patch) => ({
  title: "Camiseta",
  description: "",
  media: {},
  drafts: {},
  removed: [],
  added: [],
  ...patch,
});

test("opening and closing the editor changes nothing", () => {
  assert.equal(hasEdits(item, edit({ drafts: { a: { title: "S ", sku: "S1" } } })), false);
});

test("every block leaves in one request with only what changed", () => {
  assert.deepEqual(
    productEditBody(
      item,
      edit({
        title: " Camiseta deportiva ",
        media: { thumbnail: "x" },
        drafts: { a: { title: "S", sku: "" }, b: { title: "Mediana", sku: "" } },
        removed: ["b"],
        added: [{ title: "L", options: { Talla: "L" } }],
        specifications: { Género: "Hombre" },
      }),
    ),
    {
      thumbnail: "x",
      title: "Camiseta deportiva",
      variants: {
        update: [{ id: "a", sku: null }],
        add: [{ title: "L", options: { Talla: "L" } }],
        remove: ["b"],
      },
      specifications: { Género: "Hombre" },
    },
  );
});

test("a product without options shows its variant as the only one", () => {
  assert.equal(isDefaultVariant({ title: "Default" }), true);
  assert.equal(isDefaultVariant({ title: "S" }), false);
});
