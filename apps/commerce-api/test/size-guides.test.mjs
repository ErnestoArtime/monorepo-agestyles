import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSizeGuides, productMeasures, readSizeGuides } from "../src/lib/size-guide-rules.ts";

test("a guide has a text, a photo or both, one per type of size", () => {
  const photo = "https://x.test/tallas.jpg";
  assert.deepEqual(
    parseSizeGuides({
      guides: [
        { size_type: " Talla  de calzado ", text: " 36 · 23 cm\r\n37 · 24 cm " },
        { size_type: null, photo, other: "x" },
      ],
    }),
    [
      { size_type: "Talla de calzado", text: "36 · 23 cm\n37 · 24 cm", photo: null },
      { size_type: null, text: null, photo },
    ],
  );
  const fails = (guides, message) => assert.throws(() => parseSizeGuides({ guides }), message);
  fails(undefined, /Faltan/);
  fails([{ size_type: "Talla" }], /Escribe la guía «Talla»/);
  fails([{ text: "a", photo: "javascript:alert(1)" }], /foto/);
  fails(
    [
      { size_type: "Talla", text: "a" },
      { size_type: "talla ", text: "b" },
    ],
    /repetida/,
  );
  fails([{ text: "a".repeat(2001) }], /2000/);
  fails(
    Array.from({ length: 13 }, (_, i) => ({ size_type: `Talla ${i}`, text: "a" })),
    /máximo 12/,
  );
});

test("what is stored never breaks the page", () => {
  for (const stored of [undefined, null, "x", [{ photo: "http://x.test" }]])
    assert.deepEqual(readSizeGuides(stored), []);
});

test("the measures come from the characteristic with that name", () => {
  const with_ = (catalog_specifications) => productMeasures({ catalog_specifications });
  assert.equal(with_({ Género: "Mujer", Medidas: " Pecho 92 cm " }), "Pecho 92 cm");
  assert.equal(with_({ Género: "Mujer" }), null);
  assert.equal(productMeasures(null), null);
});
