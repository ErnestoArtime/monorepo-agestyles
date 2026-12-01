import assert from "node:assert/strict";
import { findMunicipality, HAVANA_MUNICIPALITIES } from "../src/havana.ts";

assert.equal(HAVANA_MUNICIPALITIES.length, 15);
assert.equal(new Set(HAVANA_MUNICIPALITIES).size, 15);
assert.equal(findMunicipality("  plaza de la revolucion "), "Plaza de la Revolución");
assert.equal(findMunicipality("PLAYA"), "Playa");
assert.equal(findMunicipality("La Habana"), null);
assert.equal(findMunicipality(undefined), null);
console.log("PASS: municipios de La Habana");
