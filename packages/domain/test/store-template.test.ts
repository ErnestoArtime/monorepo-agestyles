import assert from "node:assert/strict";
import {
  ACCENTS,
  CARDS,
  DEFAULT_TEMPLATE,
  HEADERS,
  STRUCTURES,
  StoreTemplateError,
  effectiveCard,
  fitTemplate,
  isDefaultTemplate,
  parseStoreTemplate,
  readStoreTemplate,
} from "../src/store-template.ts";

/** Run with `node test/store-template.test.ts` (Node 24 strips the types). */

assert.equal(STRUCTURES.length * ACCENTS.length * CARDS.length * HEADERS.length, 108);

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

console.log("store-template: ok");
