import assert from "node:assert/strict";
import test from "node:test";
import { hasDraftContent, isProductDraft } from "../lib/product-draft-data.ts";

const empty = {
  title: "",
  brand: "",
  brandValueId: null,
  categoryId: null,
  description: "",
  variantTitle: "",
  showVariant: false,
  sku: "",
  tone: "commercial",
  photos: [],
  sizeAttributeId: null,
  sizeValueIds: [],
  specValues: {},
};
test("preserves work started with a SKU, brand, size or variant before the title", () => {
  assert.equal(hasDraftContent(empty), false);
  for (const change of [
    { sku: "SKU-1" },
    { brand: "AgeStyles" },
    { sizeValueIds: ["xl"] },
    { variantTitle: "Azul" },
  ]) {
    assert.ok(hasDraftContent({ ...empty, ...change }));
  }
});
test("rejects incomplete drafts before restoring the first product", () => {
  const valid = { ...empty, saved_at: new Date().toISOString() };
  assert.ok(isProductDraft(valid));
  for (const change of [
    { photos: null },
    { sizeValueIds: [null] },
    { specValues: { color: 3 } },
    { sku: undefined },
    { saved_at: "?" },
  ]) {
    assert.equal(isProductDraft({ ...valid, ...change }), false);
  }
});
