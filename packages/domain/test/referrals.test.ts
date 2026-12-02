import assert from "node:assert/strict";
import { normalizeReferral, referralLink, referralStatusLabel } from "../src/referrals.ts";

/** Run with `node test/referrals.test.ts` (Node 24 strips the types). */

assert.equal(normalizeReferral(" Mi-Tienda-9 "), "mi-tienda-9");
assert.equal(normalizeReferral(""), null);
assert.equal(normalizeReferral(undefined), null);
assert.equal(normalizeReferral("-empieza-mal"), null);
assert.equal(normalizeReferral("con espacios"), null);
assert.equal(normalizeReferral("<script>"), null);
assert.equal(normalizeReferral("a".repeat(70)), null);

assert.equal(
  referralLink("https://negocio.eav-labs.com/", "mi-tienda"),
  "https://negocio.eav-labs.com/alta-negocio?ref=mi-tienda",
);

assert.equal(referralStatusLabel("open"), "Tienda abierta");
assert.equal(referralStatusLabel("pending_approval"), "En revisión");
assert.equal(referralStatusLabel("rareza"), "En revisión");

console.log("referrals: ok");
