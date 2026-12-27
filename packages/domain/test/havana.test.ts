import assert from "node:assert/strict";
import { findMunicipality, HAVANA_MUNICIPALITIES, havanaDay, havanaMoment } from "../src/havana.ts";

assert.equal(HAVANA_MUNICIPALITIES.length, 15);
assert.equal(new Set(HAVANA_MUNICIPALITIES).size, 15);
assert.equal(findMunicipality("  plaza de la revolucion "), "Plaza de la Revolución");
assert.equal(findMunicipality("PLAYA"), "Playa");
assert.equal(findMunicipality("La Habana"), null);
assert.equal(findMunicipality(undefined), null);
console.log("PASS: municipios de La Habana");

// A typed day is a whole day in La Habana.
assert.equal(havanaMoment("2026-12-27", true)?.toISOString(), "2026-12-28T04:59:59.000Z");
assert.equal(havanaMoment("2026-07-01")?.toISOString(), "2026-07-01T04:00:00.000Z");
assert.equal(havanaMoment("mañana"), null);
assert.equal(havanaDay("2026-12-28T04:59:59.000Z"), "2026-12-27");
