import assert from "node:assert/strict";
import {
  activeClosure,
  closedMessage,
  closureReturn,
  parseClosure,
  StoreClosureError,
} from "../src/store-closure.ts";

const now = new Date("2026-12-30T02:00:00Z"); // still the 29th in La Habana
const closed = { closed: true, back_on: "2026-12-30", note: " Estamos  de fiesta " };

// The day is La Habana's: at 02:00 UTC of the 30th it is still the 29th there.
assert.deepEqual(parseClosure(closed, now), { back_on: "2026-12-30", note: "Estamos de fiesta" });
assert.throws(() => parseClosure({ ...closed, back_on: "2026-12-29" }, now), /mañana/);
assert.deepEqual(parseClosure({ closed: true, back_on: "" }, now), { back_on: null, note: null });
assert.equal(parseClosure({ closed: false, back_on: "x" }, now), null);
for (const wrong of [
  {},
  { closed: "true" },
  { closed: true, back_on: "15/01/2027" },
  { closed: true, back_on: "2027-02-30" },
  { closed: true, back_on: "2029-01-01" },
  { closed: true, note: "a".repeat(161) },
  { closed: true, note: 4 },
])
  assert.throws(() => parseClosure(wrong, now), StoreClosureError);

const stored = { closed: true, back_on: "2026-12-30", note: "Estamos de fiesta" };
assert.equal(activeClosure(stored, now)?.back_on, "2026-12-30");
assert.equal(
  activeClosure(stored, new Date("2026-12-30T05:00:00Z")),
  null,
  "it opens by itself at midnight in La Habana",
);
assert.deepEqual(activeClosure({ closed: true }, now), { back_on: null, note: null });
for (const open of [null, undefined, "", "x", {}, { closed: false }, { closed: "true" }])
  assert.equal(activeClosure(open, now), null);

assert.equal(
  closureReturn({ back_on: "2027-01-15", note: null }),
  "Vuelve el viernes, 15 de enero",
);
assert.equal(
  closedMessage({ back_on: null, note: null }, "Bodega"),
  "Bodega está cerrada por ahora y no admite pedidos.",
);
console.log("store closure: ok");
