import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const { listReferrals, recordReferral } = await import("../src/lib/referrals.ts");

const sellers = [
  { id: "sel_a", name: "Tienda A", handle: "tienda-a", status: "open", metadata: null },
  {
    id: "sel_b",
    name: "Tienda B",
    handle: "tienda-b",
    status: "pending_approval",
    metadata: { agestyles_referral: { by: "sel_a" } },
  },
  {
    id: "sel_c",
    name: "Tienda C",
    handle: "tienda-c",
    status: "open",
    metadata: { agestyles_referral: { by: "sel_z" } },
  },
  { id: "sel_new", name: "Nueva", handle: "nueva", status: "pending_approval", metadata: null },
];
const scope = {
  resolve: () => ({
    graph: async ({ filters = {} }) => ({
      data: sellers.filter((seller) =>
        Object.entries(filters).every(([key, value]) => seller[key] === value),
      ),
    }),
  }),
};

test("lists only the stores this store invited, with their status in Spanish", async () => {
  const result = await listReferrals(scope, "sel_a", "https://negocio.example/");
  assert.equal(result.link, "https://negocio.example/alta-negocio?ref=tienda-a");
  assert.deepEqual(result.referred, [
    { name: "Tienda B", status: "pending_approval", label: "En revisión" },
  ]);
});

test("a store without a public address has no link yet", async () => {
  const result = await listReferrals(
    { resolve: () => ({ graph: async () => ({ data: [{ id: "sel_x", handle: null }] }) }) },
    "sel_x",
    "https://negocio.example",
  );
  assert.equal(result.link, null);
});

test("an invalid, unknown or self invitation never throws or blocks the registration", async () => {
  await recordReferral(scope, "sel_new", undefined);
  await recordReferral(scope, "sel_new", "<script>");
  await recordReferral(scope, "sel_new", "no-existe");
  await recordReferral(scope, "sel_a", "tienda-a"); // invited by itself
});
