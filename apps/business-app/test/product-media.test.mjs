import assert from "node:assert/strict";
import test from "node:test";
import {
  movePhoto,
  photoColorsUpdate,
  productMediaUpdate,
  productPhotos,
  variantSummary,
} from "../lib/product-media.ts";

const a = { url: "https://media.test/frente.jpg" };
const b = { url: "https://media.test/lado.jpg" };
const c = { url: "https://media.test/atrás.jpg" };

test("opens the cover first without duplicating existing photos or recording an edit", () => {
  assert.deepEqual(productPhotos([a, b, b], b.url), [b, a]);
  assert.deepEqual(productMediaUpdate([a, b, b], b.url, [b, a]), {});
});

test("adding and removing multiple photos sends the complete deduplicated image set", () => {
  assert.deepEqual(productMediaUpdate([a, b], a.url, [a, c, c]), { images: [a, c] });
});

test("a new cover also goes first in the gallery buyers see", () => {
  assert.deepEqual(productMediaUpdate([a, b], a.url, [b, a]), {
    thumbnail: b.url,
    images: [b, a],
  });
});

test("photos move one place and keep their colour while they stay", () => {
  assert.deepEqual(movePhoto([a, b, c], b.url, 1), [a, c, b]);
  assert.deepEqual(movePhoto([a, b, c], a.url, -1), [a, b, c]);
  assert.deepEqual(productMediaUpdate([a, b, c], a.url, [a, c, b]), { images: [a, c, b] });
  const colors = { [a.url]: "Azul", [b.url]: "Rojo" };
  assert.equal(photoColorsUpdate(colors, { ...colors }, [a, b]), undefined);
  assert.deepEqual(photoColorsUpdate(colors, colors, [a]), { [a.url]: "Azul" });
});

test("keeps a legacy thumbnail as a photo when selecting another cover", () => {
  assert.deepEqual(productMediaUpdate([b], a.url, [b, a]), { images: [b, a], thumbnail: b.url });
});

test("removing the last photo clears the image set and cover explicitly", () => {
  assert.deepEqual(productMediaUpdate([a], a.url, []), { images: [], thumbnail: null });
});

test("membership edits retain product-image IDs, including an existing cover", () => {
  const saved = { ...a, id: "img_1" };
  assert.deepEqual(productPhotos([saved], a.url), [saved]);
  assert.deepEqual(productMediaUpdate([saved, b], a.url, [saved, c]), {
    images: [saved, c],
  });
});

test("variant labels include numbers, colors and the exact overflow", () => {
  assert.equal(variantSummary([]), "Sin variantes");
  assert.equal(variantSummary([{ title: "Default", sku: "REF-01" }]), "REF-01");
  const rows = ["38", "Azul", "M", "XL", "XXL", "XXXL"].map((title) => ({ title }));
  assert.equal(variantSummary(rows.slice(0, 4)), "38 · Azul · M · XL");
  assert.equal(variantSummary(rows), "38 · Azul · M · XL · +2");
});

test("replacing a studio cover retains the secondary image identity and order", () => {
  const model = { ...b, id: "img_model" };
  assert.deepEqual(productMediaUpdate([a, model], a.url, [c, model]), {
    thumbnail: c.url,
    images: [c, model],
  });
});

test("variant quantities follow IDs, including zero and unknown, and expand inline", () => {
  const rows = ["S", "M", "L", "XL", "XXL"].map((title) => ({ id: title, title }));
  const stock = new Map([
    ["XL", 1],
    ["L", 2],
    ["S", 0],
  ]);
  assert.equal(
    variantSummary(rows, stock),
    "S\u00a0×\u00a00 · M\u00a0×\u00a0— · L\u00a0×\u00a02 · XL\u00a0×\u00a01 · +1",
  );
  assert.equal(
    variantSummary(rows, stock, true),
    "S\u00a0×\u00a00 · M\u00a0×\u00a0— · L\u00a0×\u00a02 · XL\u00a0×\u00a01 · XXL\u00a0×\u00a0—",
  );
  assert.equal(
    variantSummary([{ id: "L", title: "Default", sku: "REF" }], stock),
    "REF\u00a0×\u00a02",
  );
});

test("AI edits only the chosen photo and carries its colour, without reusing the old image id", async () => {
  const { replaceProcessedPhoto } = await import("../lib/product-media.ts");
  const photos = [a, { ...b, id: "original" }, c];
  const colors = { [b.url]: "Negro" };
  const url = "https://media.test/clean.png";
  const result = replaceProcessedPhoto(photos, colors, b.url, url);
  assert.deepEqual(result.photos, [a, { url }, c]);
  assert.deepEqual(result.colors, { [url]: "Negro" });
  assert.equal(photos[1].id, "original");
  assert.equal(replaceProcessedPhoto([a], colors, b.url, url), null);
  assert.equal(replaceProcessedPhoto(photos, colors, b.url, a.url), null);
  assert.deepEqual(replaceProcessedPhoto([], {}, null, url).photos, [{ url }]);
});
