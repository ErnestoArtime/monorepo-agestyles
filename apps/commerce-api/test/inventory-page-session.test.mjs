import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const {
  inventoryLabEnabled,
  parseInventoryLabRequest,
  authorizeInventoryLab,
  inventoryRevisionKey,
  inventorySourceRevision,
  assertInventoryRevision,
  inventoryPriceProvenance,
} = await import("../src/lib/inventory-page-session.ts");
const ctx = {
  actorType: "member",
  actorId: "m",
  sellerId: "s",
  sellerMemberId: "l",
  permissionsEnforced: true,
  permissions: { inventory_items: "view", products: "view", offers: "view" },
};
const env = {
  AGESTYLES_CI_DISPOSABLE: "true",
  AGESTYLES_INVENTORY_PAGE_LAB: "true",
  EXPO_PUBLIC_MEDUSA_URL: "http://127.0.0.1:19081",
  DATABASE_URL: "postgres://test@127.0.0.1:15472/agestyles_mercur_lab",
};
const first = { priceMode: "full", q: "sku 001", limit: 1, activity: true };
test("lab disabled default and exact disposable scope only", () => {
  assert(!inventoryLabEnabled({}));
  assert(inventoryLabEnabled(env));
  for (const bad of [
    { ...env, AGESTYLES_CI_DISPOSABLE: "false" },
    { ...env, DATABASE_URL: "postgres://x@localhost:15472/agestyles_mercur_lab" },
    { ...env, EXPO_PUBLIC_MEDUSA_URL: "https://production.example" },
  ])
    assert(!inventoryLabEnabled(bad));
});
test("revision canonical scope/filter/asOf, offset and export share selection, mutation stale", () => {
  const now = 10000000000,
    a = parseInventoryLabRequest(first, now);
  const key = inventoryRevisionKey(ctx, a),
    wire = {
      format: "tuple-v1",
      items: [
        ["i2", "002"],
        ["i1", "001"],
      ],
      prices: [["p", 0]],
      activityLoaded: true,
    };
  const revision = inventorySourceRevision(wire, key);
  const reordered = { ...wire, items: [...wire.items].reverse() };
  assert.equal(inventorySourceRevision(reordered, key), revision);
  const second = parseInventoryLabRequest(
    { ...first, offset: 1, revision, asOf: a.asOf },
    now + 1000,
  );
  assert.equal(inventoryRevisionKey(ctx, second), key);
  const exp = parseInventoryLabRequest(
    { ...first, operation: "export", revision, asOf: a.asOf },
    now + 1000,
  );
  assert.equal(inventoryRevisionKey(ctx, exp), key);
  assert.notEqual(inventorySourceRevision({ ...wire, prices: [["p", 1]] }, key), revision);
  assert.throws(
    () =>
      assertInventoryRevision(
        revision,
        inventorySourceRevision({ ...wire, prices: [["p", null]] }, key),
      ),
    { status: 409 },
  );
  assert.notEqual(inventoryRevisionKey({ ...ctx, sellerId: "other" }, second), key);
  assert.notEqual(
    inventoryRevisionKey(ctx, { ...second, query: { ...second.query, q: "other" } }),
    key,
  );
  assert.throws(() => parseInventoryLabRequest({ ...first, offset: 1 }, now), { status: 400 });
  assert.throws(
    () => parseInventoryLabRequest({ ...first, revision, asOf: a.asOf }, now + 16 * 60000),
    { status: 409 },
  );
});
test("price outage vs absence/zero provenance and explicit stock only", () => {
  const full = parseInventoryLabRequest({ priceMode: "full" });
  assert.equal(inventoryPriceProvenance(ctx, "full", true), "verified");
  assert.equal(inventoryPriceProvenance(ctx, "full", false), "unavailable");
  const masked = { ...ctx, permissions: { inventory_items: "view" } };
  assert.throws(() => authorizeInventoryLab(masked, full), { status: 403 });
  const stock = parseInventoryLabRequest({ priceMode: "stock-only" });
  assert.equal(authorizeInventoryLab(ctx, stock).permissions.offers, undefined);
  assert.equal(inventoryPriceProvenance(ctx, "stock-only", true), "not-requested");
  assert.equal(inventoryPriceProvenance(masked, "stock-only", true), "not-authorized");
  assert.throws(
    () => parseInventoryLabRequest({ priceMode: "stock-only", filters: { min: "0" } }),
    { status: 403 },
  );
  assert.throws(() => parseInventoryLabRequest({ priceMode: "full", operation: "export" }), {
    status: 400,
  });
  assert.throws(() => parseInventoryLabRequest({ priceMode: "full", sellerId: "foreign" }), {
    status: 400,
  });
});
