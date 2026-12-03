import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decideSubdomain,
  listSubdomainRequests,
  requestSubdomain,
} from "../src/lib/store-subdomain.ts";

const record = (requested, status) => ({ requested, status, requested_at: "2026-12-03T10:00:00Z" });
const sellers = () => [
  {
    id: "sel_a",
    name: "Tienda A",
    handle: "a",
    status: "open",
    metadata: { agestyles_subdomain: record("casa", "approved") },
  },
  {
    id: "sel_b",
    name: "Tienda B",
    handle: "b",
    status: "open",
    metadata: { agestyles_subdomain: record("flor", "pending") },
  },
  { id: "sel_c", name: "Tienda C", handle: "c", status: "open", metadata: null },
];
const scopeWith = (rows) => ({
  resolve: () => ({
    graph: async ({ filters }) => ({
      data: filters?.id ? rows.filter((row) => row.id === filters.id) : rows,
    }),
  }),
});

test("a reserved or malformed name is rejected before anything is read", async () => {
  await assert.rejects(
    () => requestSubdomain(scopeWith(sellers()), "sel_c", "www"),
    (error) => error.type === "invalid_data" && /reservado/.test(error.message),
  );
  await assert.rejects(() => requestSubdomain(scopeWith(sellers()), "sel_c", "a"), {
    type: "invalid_data",
  });
});

test("a name another store holds is taken, a rejected one is free", async () => {
  await assert.rejects(
    () => requestSubdomain(scopeWith(sellers()), "sel_c", "Casa"),
    (error) => /en uso/.test(error.message),
  );
  await assert.rejects(() => requestSubdomain(scopeWith(sellers()), "sel_c", "flor"), {
    type: "invalid_data",
  });
});

test("a store with an approved name cannot ask for another", async () => {
  await assert.rejects(() => requestSubdomain(scopeWith(sellers()), "sel_a", "otra-casa"), {
    type: "not_allowed",
  });
});

test("the review list puts pending first and flags clashes", async () => {
  const rows = sellers();
  rows[2].metadata = { agestyles_subdomain: record("flor", "pending") }; // same name as B
  const { requests } = await listSubdomainRequests(scopeWith(rows), "tiendas.ejemplo.com");
  assert.equal(requests[0].status, "pending");
  const clash = requests.find((row) => row.seller_id === "sel_c");
  assert.equal(clash.free, false);
  assert.deepEqual(clash.clashes_with, ["Tienda B"]);
  assert.equal(requests.find((row) => row.seller_id === "sel_a").host, "casa.tiendas.ejemplo.com");
});

test("deciding needs a reason to reject and a free name to approve", async () => {
  await assert.rejects(
    () => decideSubdomain(scopeWith(sellers()), "sel_b", { decision: "reject" }),
    { type: "invalid_data" },
  );
  await assert.rejects(
    () => decideSubdomain(scopeWith(sellers()), "sel_c", { decision: "approve" }),
    { type: "not_found" },
  );
  const rows = sellers();
  rows[2].metadata = { agestyles_subdomain: record("casa", "pending") }; // A already holds «casa»
  await assert.rejects(
    () => decideSubdomain(scopeWith(rows), "sel_c", { decision: "approve" }),
    (error) => /Otro negocio/.test(error.message),
  );
});
