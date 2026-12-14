import assert from "node:assert/strict";
import {
  buildSpecificationFacets,
  compareCatalogProducts,
  matchesSpecificationFilters,
  parseSpecificationFilters,
  type CatalogField,
} from "../src/catalog-pim.ts";

/** Run with `node test/catalog-facets.test.ts` (Node 24 strips the types). AG-124. */

const field = (overrides: Partial<CatalogField>): CatalogField => ({
  attribute_handle: "x",
  key: "x",
  scope: "product",
  type: "select",
  required: false,
  options: [],
  ...overrides,
});

const fields: CatalogField[] = [
  field({ key: "Material", options: ["Cuero", "Sintético", "Textil"], filterable: true }),
  field({ key: "Uso", options: ["Deportivo", "Casual"], filterable: true }),
  field({ key: "Potencia", type: "number", unit_symbol: "W", filterable: true }),
  field({ key: "Inalámbrico", type: "boolean", filterable: true }),
  field({ key: "Cuidados", type: "text" }),
  field({ key: "Oculto", options: ["A", "B"], filterable: true, visible: false }),
  field({ key: "SinFiltro", options: ["A", "B"] }),
];

const products = [
  {
    specifications: {
      Material: "Textil",
      Uso: "Casual",
      Potencia: "900",
      Inalámbrico: "No",
      Oculto: "A",
      SinFiltro: "A",
    },
  },
  {
    specifications: {
      material: "cuero",
      Uso: "Deportivo",
      Potencia: "1200",
      Inalámbrico: "Sí",
      Oculto: "B",
      SinFiltro: "B",
    },
  },
  { specifications: { Material: "Cuero", Uso: "Casual", Potencia: "90" } },
  { specifications: null },
];

// Parsing ignores bad input instead of failing the catalog.
assert.deepEqual(parseSpecificationFilters('{"Material":" Cuero ","Uso":3,"":"x"}'), {
  Material: "Cuero",
});
assert.deepEqual(parseSpecificationFilters("no-json"), {});
assert.deepEqual(parseSpecificationFilters("[1]"), {});
assert.deepEqual(parseSpecificationFilters(undefined), {});
const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, "v"]));
assert.equal(Object.keys(parseSpecificationFilters(JSON.stringify(many))).length, 10);

// Keys and values match without case; missing values never match.
assert.equal(matchesSpecificationFilters(products[1].specifications, { Material: "Cuero" }), true);
assert.equal(matchesSpecificationFilters(products[0].specifications, { material: "CUERO" }), false);
assert.equal(matchesSpecificationFilters(null, { Material: "Cuero" }), false);
assert.equal(matchesSpecificationFilters(null, {}), true);

const open = buildSpecificationFacets(fields, products);
assert.deepEqual(
  open.map((facet) => facet.key),
  ["Material", "Uso", "Potencia", "Inalámbrico"],
  "only visible, filterable select/number/boolean fields",
);
assert.deepEqual(
  open[0].values,
  [
    { value: "cuero", count: 2 },
    { value: "Textil", count: 1 },
  ],
  "family option order, case-insensitive counts",
);
assert.deepEqual(
  open[2].values.map((v) => v.value),
  ["90", "900", "1200"],
  "numeric order",
);
assert.equal(open[2].unit_symbol, "W");
assert.deepEqual(
  open[3].values.map((v) => v.value),
  ["Sí", "No"],
);

// Choosing a material keeps the other materials visible but narrows the rest.
const chosen = buildSpecificationFacets(fields, products, { Material: "Cuero" });
const material = chosen.find((facet) => facet.key === "Material");
assert.equal(material?.values.length, 2);
const use = chosen.find((facet) => facet.key === "Uso");
assert.deepEqual(
  use?.values.map((v) => v.value),
  ["Deportivo", "Casual"],
);
// Inalámbrico only has «Sí» among leather products: dropped (one value, not filtered).
assert.equal(
  chosen.some((facet) => facet.key === "Inalámbrico"),
  false,
);
// …but kept when it is itself the active filter.
const onlyYes = buildSpecificationFacets(fields, products, {
  Material: "Cuero",
  Inalámbrico: "Sí",
});
assert.ok(onlyYes.some((facet) => facet.key === "Inalámbrico"));

// Comparison rows say whether values differ.
const comparison = compareCatalogProducts([
  {
    id: "a",
    name: "A",
    catalog_family_version_id: "v1",
    specifications: { Material: "Cuero", Uso: "Casual" },
  },
  {
    id: "b",
    name: "B",
    catalog_family_version_id: "v1",
    specifications: { Material: " cuero ", Uso: "Deportivo", Potencia: "9" },
  },
]);
const differs = Object.fromEntries(comparison.attributes.rows.map((row) => [row.key, row.differs]));
assert.deepEqual(differs, { Material: false, Potencia: true, Uso: true });

console.log("PASS: specification filters parse, match, facet and comparison differences");
