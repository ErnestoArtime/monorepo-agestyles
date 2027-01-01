import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(/^\.\.?\/[\w-]+$/.test(name) ? `${name}.ts` : name, context),
});
const { combinations, copyForm, EMPTY_FORM, saleRows, variantBody, variantIssues } =
  await import("../lib/new-product.ts");
const { hasDraftContent, isProductDraft } = await import("../lib/product-draft-data.ts");
hooks.deregister();
const variantsProblem = (form) => variantIssues(form)[0]?.message ?? null;

const names = {
  sku: "ab 1",
  onlyTitle: "Única",
  sizeName: "Talla de camiseta",
  colorName: "Color",
};
const form = { ...EMPTY_FORM, sizes: ["S", "M"], colors: ["Azul", "Marrón claro"], price: "12,50" };

test("every size with every colour, without the ones taken out", () => {
  assert.deepEqual(
    combinations(form).map(({ title }) => title),
    ["S / Azul", "S / Marrón claro", "M / Azul", "M / Marrón claro"],
  );
  const body = variantBody({ ...form, removed: ["S / Azul", "M / Azul"] }, names);
  assert.deepEqual(body[0], {
    title: "S / Marrón claro",
    options: { "Talla de camiseta": "S", Color: "Marrón claro" },
    sku: "AB-1-S-MARRON-CLARO",
  });
  assert.equal(body.length, 2);
  assert.deepEqual(variantBody(EMPTY_FORM, names), [{ title: "Única", sku: "ab 1" }]);
});

test("one price for all or one each; units never go without a price", () => {
  const typed = { ...form, colors: [], sales: { S: { price: "9", stock: "3" } } };
  assert.deepEqual(saleRows(typed, "Única"), [
    { title: "S", price: 12.5, stock: 3 },
    { title: "M", price: 12.5 },
  ]);
  assert.deepEqual(saleRows({ ...typed, samePrice: false }, "Única"), [
    { title: "S", price: 9, stock: 3 },
  ]);
  assert.deepEqual(
    saleRows({ ...EMPTY_FORM, price: "5", sales: { "": { price: "", stock: "0" } } }, "Única"),
    [{ title: "Única", price: 5, stock: 0 }],
  );
  assert.equal(variantsProblem(typed), null);
  assert.equal(variantsProblem(EMPTY_FORM), null);
  assert.match(variantsProblem({ ...typed, price: "" }), /precio de «S»/);
  assert.match(variantsProblem({ ...form, price: "0" }), /precio entre/);
  assert.match(
    variantsProblem({ ...form, removed: combinations(form).map((v) => v.title) }),
    /al menos/,
  );
  assert.match(
    variantsProblem({
      ...form,
      sizes: Array.from({ length: 31 }, (_, i) => `${i}`),
    }),
    /62 variantes/,
  );
});

test("each mistake says its own field, all of them at once", () => {
  const typed = {
    ...form,
    colors: [],
    samePrice: false,
    sales: { S: { price: "", stock: "3" }, M: { price: "1,999", stock: "1,5" } },
  };
  assert.deepEqual(
    variantIssues(typed).map(({ field }) => field),
    ["price:S", "price:M", "stock:M"],
  );
  const common = { ...typed, samePrice: true, price: "0" };
  assert.deepEqual(
    variantIssues(common).map(({ field }) => field),
    ["price:", "stock:M"],
  );
});

test("a copy keeps sizes, colours and prices, never the units", () => {
  const variant = (id, size, color) => ({
    id,
    title: `${size} / ${color}`,
    options: [
      { value: color, option: { title: "Color" } },
      { value: size, option: { title: "Talla" } },
    ],
  });
  const source = {
    variants: [variant("1", "M", "Azul"), variant("2", "S", "Rojo"), variant("3", "S", "Azul")],
    prices: [
      { variant_id: "1", price: 10 },
      { variant_id: "2", price: 12.5 },
      { variant_id: "3", price: 10 },
    ],
  };
  const lists = [
    { id: "shoes", values: ["40"] },
    { id: "shirts", values: ["S", "M", "L"] },
  ];
  const copy = copyForm(source, lists, ["Azul", "Rojo"]);
  assert.equal(copy.sizeListId, "shirts");
  assert.equal(copy.lost, false);
  assert.deepEqual(copy.form.sizes, ["S", "M"]);
  assert.deepEqual(copy.form.removed, ["M / Rojo"]);
  assert.deepEqual(copy.form.sales["S / Rojo"], { price: "12,5", stock: "" });
  assert.equal(copyForm(source, [], ["Azul", "Rojo"]).lost, true);
  const single = copyForm(
    { variants: [{ id: "1", title: "Default" }], prices: [{ variant_id: "1", price: 7 }] },
    lists,
    [],
  );
  assert.deepEqual(
    [single.form.price, single.form.samePrice, single.onlyTitle, single.lost],
    ["7", true, "", false],
  );
});

test("the draft keeps the mark of its creation and rejects a damaged form", () => {
  const draft = {
    saved_at: new Date().toISOString(),
    title: "",
    brand: "",
    brandValueId: null,
    categoryId: null,
    description: "",
    variantTitle: "",
    sku: "",
    tone: "commercial",
    photos: [],
    sizeAttributeId: null,
    specValues: {},
    requestId: "abc-12345678",
    form,
  };
  assert.ok(isProductDraft(draft) && hasDraftContent(draft));
  assert.ok(!hasDraftContent({ ...draft, form: EMPTY_FORM }));
  assert.ok(!isProductDraft({ ...draft, form: { ...form, sales: { S: 1 } } }));
  assert.ok(!isProductDraft({ ...draft, requestId: 1 }));
});
