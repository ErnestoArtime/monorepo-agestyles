import assert from "node:assert/strict";
import {
  SubdomainError,
  canRequestSubdomain,
  normalizeSubdomain,
  subdomainFromHost,
  parseSubdomainDecision,
  readSubdomain,
  subdomainConflicts,
  subdomainHost,
  subdomainStatusLabel,
} from "../src/store-subdomain.ts";

/** Run with `node test/store-subdomain.test.ts` (Node 24 strips the types). */

assert.equal(normalizeSubdomain(" La Casita "), "la-casita");
assert.equal(normalizeSubdomain("Ñandú_5"), "nandu-5");
for (const bad of ["ab", "-casa", "casa-", "ca--sa", "con*simbolo", "a".repeat(31), "12345", ""]) {
  assert.throws(() => normalizeSubdomain(bad), SubdomainError, bad);
}
for (const reserved of ["www", "API", "Negocio", "eav-labs", "agestyles"]) {
  assert.throws(() => normalizeSubdomain(reserved), /reservado/, reserved);
}

assert.equal(readSubdomain(undefined), null);
assert.equal(readSubdomain({ status: "approved" }), null);
const stored = readSubdomain({ requested: "casa", status: "rara", requested_at: "2026-12-03" });
assert.equal(stored?.status, "pending");
assert.equal(readSubdomain({ requested: "casa", status: "approved" })?.status, "approved");

assert.ok(canRequestSubdomain(null));
assert.ok(canRequestSubdomain(readSubdomain({ requested: "a1b", status: "rejected" })));
assert.ok(canRequestSubdomain(readSubdomain({ requested: "a1b", status: "pending" })));
assert.ok(!canRequestSubdomain(readSubdomain({ requested: "a1b", status: "approved" })));

assert.equal(subdomainStatusLabel("approved"), "Aprobado");
assert.equal(subdomainStatusLabel("rejected"), "Rechazado");
assert.equal(subdomainStatusLabel("loquesea"), "En revisión");

assert.equal(subdomainHost("casa", "tiendas.ejemplo.com"), "casa.tiendas.ejemplo.com");
assert.equal(subdomainHost("casa", "https://*.ejemplo.com/"), "casa.ejemplo.com");
assert.equal(subdomainHost("casa", ""), null);
assert.equal(subdomainHost("casa", undefined), null);

assert.deepEqual(parseSubdomainDecision({ decision: "approve" }), {
  decision: "approve",
  reason: null,
});
assert.deepEqual(
  parseSubdomainDecision({ decision: "reject", reason: " Se parece a otra marca " }),
  {
    decision: "reject",
    reason: "Se parece a otra marca",
  },
);
assert.throws(() => parseSubdomainDecision({ decision: "reject" }), SubdomainError);
assert.throws(() => parseSubdomainDecision({ decision: "x" }), SubdomainError);
assert.throws(() => parseSubdomainDecision(null), SubdomainError);

const record = (requested: string, status: string) => readSubdomain({ requested, status });
const others = [
  { seller_id: "sel_a", record: record("casa", "approved") },
  { seller_id: "sel_b", record: record("flor", "pending") },
  { seller_id: "sel_c", record: record("sol", "rejected") },
  { seller_id: "sel_d", record: null },
];
assert.deepEqual(subdomainConflicts("casa", "sel_z", others), ["sel_a"]);
assert.deepEqual(subdomainConflicts("flor", "sel_z", others), ["sel_b"]);
assert.deepEqual(subdomainConflicts("sol", "sel_z", others), []);
assert.deepEqual(subdomainConflicts("casa", "sel_a", others), []);
assert.deepEqual(subdomainConflicts("libre", "sel_z", others), []);

console.log("store-subdomain: ok");

// AG-125: from the Host header back to the store name.
assert.equal(subdomainFromHost("lacasita.eav-labs.com", "eav-labs.com"), "lacasita");
assert.equal(subdomainFromHost("LaCasita.eav-labs.com:443", "https://eav-labs.com"), "lacasita");
assert.equal(subdomainFromHost("eav-labs.com", "eav-labs.com"), null);
assert.equal(subdomainFromHost("a.b.eav-labs.com", "eav-labs.com"), null);
assert.equal(subdomainFromHost("tienda.eav-labs.com", "eav-labs.com"), null);
assert.equal(subdomainFromHost("la_casita.eav-labs.com", "eav-labs.com"), null);
assert.equal(subdomainFromHost("lacasita.otro.com", "eav-labs.com"), null);
assert.equal(subdomainFromHost("lacasita.eav-labs.com", ""), null);
console.log("store-subdomain host: ok");
