import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeFilterCount,
  EMPTY_FILTERS,
  listParams,
  listViewFromParams,
  NO_LIST_PARAMS,
  pricesCrossed,
} from "../src/lib/list-filters.ts";

test("los filtros, el orden y la búsqueda vuelven igual desde la dirección", () => {
  const view = {
    q: "café",
    section: "sec_1",
    filters: {
      sort: "price_asc" as const,
      category: "pcat_1",
      minPrice: "2,5",
      maxPrice: "30",
      color: "Azul",
      size: "L",
      brand: "Lefties",
      onSale: true,
      specs: { Género: "Mujer" },
    },
  };
  assert.deepEqual(listViewFromParams(listParams(view)), view);
});

test("una lista sin filtros no escribe nada en la dirección", () => {
  const params = listParams({ filters: EMPTY_FILTERS, section: null, q: "" });
  assert.deepEqual(params, NO_LIST_PARAMS);
  assert.equal(activeFilterCount(listViewFromParams(params).filters), 0);
});

test("una dirección manipulada no rompe la lista", () => {
  const { filters } = listViewFromParams({
    orden: "drop table",
    detalles: "{mal",
    rebajas: "si",
    talla: ["M", "L"],
  });
  assert.deepEqual(filters, { ...EMPTY_FILTERS, size: "M" });
  assert.deepEqual(listViewFromParams({ detalles: '["a"]' }).filters.specs, {});
  assert.deepEqual(listViewFromParams({ detalles: '{"a":1,"b":"x"}' }).filters.specs, { b: "x" });
});

test("avisa de un mínimo mayor que el máximo, también con coma", () => {
  assert.equal(pricesCrossed({ ...EMPTY_FILTERS, minPrice: "10,5", maxPrice: "10" }), true);
  assert.equal(pricesCrossed({ ...EMPTY_FILTERS, minPrice: "10", maxPrice: "10" }), false);
  assert.equal(pricesCrossed({ ...EMPTY_FILTERS, minPrice: "10" }), false);
});
