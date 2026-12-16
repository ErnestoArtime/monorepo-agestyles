import assert from "node:assert/strict";
import {
  ACCENTS,
  CARDS,
  DEFAULT_TEMPLATE,
  HEADERS,
  STRUCTURES,
  StoreTemplateError,
  contrastRatio,
  customAccentPairs,
  normalizeHexColor,
  templateAccentPairs,
  accentPairsFor,
  effectiveCard,
  fitTemplate,
  isDefaultTemplate,
  parseStoreTemplate,
  readStoreTemplate,
} from "../src/store-template.ts";

/** Run with `node test/store-template.test.ts` (Node 24 strips the types). */

// Three fixed accents plus the store's own color (AG-125).
assert.equal(STRUCTURES.length * ACCENTS.length * CARDS.length * HEADERS.length, 144);

const chosen = { structure: "menu", accent: "verde", card: "cuadrada", header: "texto" };
assert.deepEqual(parseStoreTemplate(chosen), chosen);
assert.throws(() => parseStoreTemplate({ ...chosen, structure: "otra" }), StoreTemplateError);
assert.throws(() => parseStoreTemplate({ ...chosen, accent: "#ff0000" }), StoreTemplateError);
assert.throws(() => parseStoreTemplate({ ...chosen, card: undefined }), StoreTemplateError);
assert.throws(() => parseStoreTemplate(null), StoreTemplateError);

// Reading never throws: stored data may be old, partial or wrong.
assert.deepEqual(readStoreTemplate(undefined), DEFAULT_TEMPLATE);
assert.deepEqual(readStoreTemplate("x"), DEFAULT_TEMPLATE);
assert.deepEqual(readStoreTemplate({ accent: "granate", header: "raro" }), {
  ...DEFAULT_TEMPLATE,
  accent: "granate",
});
assert.ok(isDefaultTemplate(DEFAULT_TEMPLATE));
assert.ok(!isDefaultTemplate({ ...DEFAULT_TEMPLATE, accent: "verde" }));

// Lists always use the horizontal card; grids keep the chosen one.
assert.equal(
  effectiveCard({ ...DEFAULT_TEMPLATE, structure: "catalogo", card: "cuadrada" }),
  "horizontal",
);
assert.equal(
  effectiveCard({ ...DEFAULT_TEMPLATE, structure: "menu", card: "vertical" }),
  "horizontal",
);
assert.equal(
  effectiveCard({ ...DEFAULT_TEMPLATE, structure: "vitrina", card: "cuadrada" }),
  "cuadrada",
);

// A template that needs a banner or a logo degrades instead of looking empty.
const wanted = { ...DEFAULT_TEMPLATE, structure: "escaparate", header: "centrado" } as const;
assert.deepEqual(fitTemplate(wanted, { hasLogo: true, hasBanner: true }), wanted);
assert.equal(fitTemplate(wanted, { hasLogo: true, hasBanner: false }).structure, "vitrina");
assert.equal(fitTemplate(wanted, { hasLogo: false, hasBanner: true }).header, "texto");
assert.equal(
  fitTemplate({ ...wanted, header: "texto" }, { hasLogo: false, hasBanner: true }).header,
  "texto",
);

// AG-125: the store's own brand color.
assert.equal(normalizeHexColor("#1F6B45"), "#1f6b45");
assert.equal(normalizeHexColor("abc"), "#aabbcc");
assert.equal(normalizeHexColor("verde"), null);

const brand = parseStoreTemplate({ ...chosen, accent: "propio", color: "#0A5C8E" });
assert.deepEqual(brand, { ...chosen, accent: "propio", color: "#0a5c8e" });
assert.throws(() => parseStoreTemplate({ ...chosen, accent: "propio" }), StoreTemplateError);
assert.throws(
  () => parseStoreTemplate({ ...chosen, accent: "propio", color: "#ffd60a" }),
  /demasiado claro/,
);
// A fixed accent ignores any color sent along.
assert.equal(parseStoreTemplate({ ...chosen, color: "#0a5c8e" }).color, undefined);

// Every accepted color meets AA in both themes, as text on the page and as a button.
for (const color of ["#0a5c8e", "#000000", "#8f2a3a", "#5b21b6", "#1f6b45", "#b42318", "#6b4e00"]) {
  const pairs = customAccentPairs(color);
  assert.ok(contrastRatio(pairs.light.action, "#f7f7f4") >= 4.5, color);
  assert.ok(contrastRatio(pairs.light.onAction, pairs.light.action) >= 4.5, color);
  assert.ok(contrastRatio(pairs.dark.action, "#1e2021") >= 4.5, color);
  assert.ok(contrastRatio(pairs.dark.onAction, pairs.dark.action) >= 4.5, color);
}
assert.equal(templateAccentPairs(DEFAULT_TEMPLATE), null);
assert.ok(templateAccentPairs(brand));

// Stored data with a brand color that no longer passes falls back to the default accent.
assert.equal(readStoreTemplate({ ...chosen, accent: "propio", color: "#ffff00" }).accent, "azul");
assert.equal(readStoreTemplate({ ...chosen, accent: "propio", color: "#0a5c8e" }).color, "#0a5c8e");
assert.ok(!isDefaultTemplate({ ...DEFAULT_TEMPLATE, accent: "propio", color: "#0a5c8e" }));

// AG-125: the Tienda app tints its store page with the same pairs as the Catálogo.
assert.equal(accentPairsFor(DEFAULT_TEMPLATE), null);
for (const accent of ["verde", "granate"] as const) {
  const pairs = accentPairsFor({ ...DEFAULT_TEMPLATE, accent });
  assert.ok(pairs);
  assert.ok(contrastRatio(pairs.light.action, pairs.light.onAction) >= 4.5);
  assert.ok(contrastRatio(pairs.dark.action, pairs.dark.onAction) >= 4.5);
}
assert.deepEqual(accentPairsFor(brand), templateAccentPairs(brand));

console.log("store-template: ok");
