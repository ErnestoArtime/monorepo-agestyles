import assert from "node:assert/strict";
import { test } from "node:test";
import { HAVANA_MUNICIPALITIES, HAVANA_PROVINCE } from "../../domain/src/havana.ts";
import { settledOption } from "../src/combo-box-match.ts";

const settle = (typed) => settledOption(HAVANA_MUNICIPALITIES, typed, HAVANA_PROVINCE);

test("the province is never taken for the municipality that contains its name", () => {
  for (const typed of ["La Habana", "la habana ", "LA HABANA", "La Haban", "habana", "la"])
    assert.equal(settle(typed), null, typed);
});

test("what can only be one municipality is completed, whatever its accents and case", () => {
  assert.equal(settle("la habana vieja"), "La Habana Vieja");
  assert.equal(settle("habana v"), "La Habana Vieja");
  assert.equal(settle("plaza revolucion"), "Plaza de la Revolución");
  assert.equal(settle("cerro"), "Cerro");
});

test("anything else is left for the person to choose", () => {
  assert.equal(settle("Matanzas"), null);
  assert.equal(settle("a"), null);
  assert.equal(settle("  "), null);
});
