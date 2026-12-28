import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./product-edit" ? "./product-edit.ts" : specifier, context),
});
const { draftBody, joinCandidate, joinRows, photoRow, rowProblem, separateRow } =
  await import("../lib/photo-products.ts");
hooks.deregister();

const row = (id, patch = {}) => ({
  ...photoRow(id, `file://${id}`),
  photos: [{ uri: `file://${id}`, url: `https://media/${id}.webp` }],
  state: "ready",
  title: "Tenis blancos",
  look: "tenis blanco suela azul",
  categoryId: "pcat_1",
  ...patch,
});

test("two photos of the same object are proposed as one, never joined alone", () => {
  const rows = [
    row("a"),
    row("b", { look: "tenis blancos, suela azul" }),
    row("c", { look: "gorra roja lisa" }),
  ];
  assert.equal(joinCandidate(rows, rows[1], 6)?.id, "a");
  assert.equal(joinCandidate(rows, rows[2], 6), null);
  assert.equal(joinCandidate(rows, rows[0], 6), null);
  assert.equal(joinCandidate(rows, rows[1], 1), null, "the plan's photos per product");
  assert.equal(
    joinCandidate([rows[0], { ...rows[1], apart: true }], { ...rows[1], apart: true }, 6),
    null,
  );
  const other = row("d", { categoryId: "pcat_2" });
  assert.equal(joinCandidate([rows[0], other], other, 6), null, "different categories");
});

test("joining keeps both photos and separating gives the second product back", () => {
  const joined = joinRows([row("a"), row("b", { title: "Otro" })], "b", "a");
  assert.equal(joined.length, 1);
  assert.equal(draftBody(joined[0]).images.length, 2);
  const back = separateRow([{ ...joined[0], title: "Corregido" }], "a");
  assert.deepEqual(
    back.map(({ id, title, photos }) => [id, title, photos.length]),
    [
      ["a", "Corregido", 1],
      ["b", "Otro", 1],
    ],
  );
  assert.equal(joinCandidate(back, back[1], 6), null, "it is not proposed again");
});

test("a row needs a name and its photo; the price can wait, but not the other way round", () => {
  assert.equal(rowProblem(row("a")), null);
  assert.match(rowProblem(row("a", { title: " " })), /nombre/);
  assert.match(rowProblem(photoRow("a", "x")), /nombre/);
  assert.match(rowProblem({ ...photoRow("a", "x"), title: "Gorra" }), /Reintentar/);
  assert.match(rowProblem(row("a", { stock: "3" })), /precio/);
  assert.match(rowProblem(row("a", { price: "0" })), /precio/);
  assert.match(rowProblem(row("a", { price: "5", stock: "1,5" })), /existencias/);
});

test("the draft carries its attempt, the price typed by the store and nothing else", () => {
  assert.deepEqual(draftBody(row("intento-1", { price: "12,50", stock: "3" })), {
    request_id: "intento-1",
    draft: true,
    title: "Tenis blancos",
    images: [{ url: "https://media/intento-1.webp" }],
    thumbnail: "https://media/intento-1.webp",
    categories: [{ id: "pcat_1" }],
    variants: [{ title: "Única" }],
    sale: { price: 12.5, stock: 3 },
  });
  assert.equal("sale" in draftBody(row("b")), false);
});
