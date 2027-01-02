import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const {
  discoverInventoryIdentitySchema,
  inventoryIdentitySql,
  projectInventoryIdentities,
  probeInventorySqlIdentity,
} = await import("../src/lib/inventory-sql-identity.ts");
const schema = {
  offerTable: "offer_inventory_item",
  nativeTable: "product_variant_inventory_item",
  nativeKey: "variant_id",
};
const items = [{ id: "a" }, { id: "b" }];
const o = {
  item_id: "a",
  offer_id: "oa",
  product_id: "p",
  variant_id: "v",
  variant_product_id: "p",
  required_quantity: "1",
  link_count: "1",
  verified_product_id: "p",
  offer_sku: "private-offer",
  variant_title: "M",
  variant_sku: "private-var",
  product_title: "One",
  thumbnail: null,
  status: "published",
};
const n = {
  item_id: "b",
  variant_id: "vd",
  product_id: "pd",
  variant_title: "L",
  variant_sku: "draft",
  product_title: "Draft",
  thumbnail: null,
  status: "draft",
  explicit_owner: true,
};
test("exact own offer and authorized unpriced native draft, no SKU fallback", () => {
  const out = projectInventoryIdentities(items, [o], [n], true, true);
  assert(out.complete);
  assert.equal(out.rows[0].productId, "p");
  assert.equal(out.rows[1].state, "native");
  assert.equal(out.rows[1].productId, "pd");
  assert.equal(out.rows[1].status, "draft");
  assert(!("offerSku" in out.rows[1]));
  const denied = projectInventoryIdentities(
    items,
    [o],
    [{ ...n, explicit_owner: false }],
    true,
    true,
  );
  assert.equal(denied.rows[1].state, "no-link");
  assert(!("productId" in denied.rows[1]));
});
test("role masks and ambiguity fail closed", () => {
  const onlyProduct = projectInventoryIdentities(items, [o], [n], true, false);
  assert(!JSON.stringify(onlyProduct).includes("private-offer"));
  const onlyOffer = projectInventoryIdentities(items, [o], [n], false, true);
  assert(!JSON.stringify(onlyOffer).includes("private-var"));
  assert(!("productId" in onlyOffer.rows[0]));
  const dup = projectInventoryIdentities(items, [o, { ...o, item_id: "b" }], [], true, true);
  assert(!dup.complete);
  assert(dup.rows.every((r) => r.state === "unknown"));
  const conflict = projectInventoryIdentities(items, [o], [{ ...n, item_id: "a" }], true, true);
  assert(!conflict.complete);
  assert.equal(conflict.rows[0].state, "unknown");
  assert.throws(() =>
    projectInventoryIdentities(items, [{ ...o, item_id: "foreign" }], [], true, true),
  );
});
test("SQL identifiers allowlisted; scope bound and explicit ownership, unknown schema not guessed", () => {
  const q = inventoryIdentitySql(schema);
  for (const s of Object.values(q)) assert.match(s, /seller_id=:seller/);
  assert.match(q.native, /PRODUCT_ADD/);
  assert.match(q.offered, /o.seller_id=:seller/);
  assert.throws(() => inventoryIdentitySql({ ...schema, offerTable: "evil" }));
  assert.throws(() => discoverInventoryIdentitySchema([]));
});
test("membership denial occurs before SQL", async () => {
  const ctx = {
    actorType: "member",
    actorId: "m",
    sellerId: "s",
    sellerMemberId: "l",
    permissionsEnforced: true,
    permissions: { inventory_items: "view" },
  };
  let calls = 0;
  const db = {
    transaction() {
      calls++;
      throw Error("must not run");
    },
  };
  await assert.rejects(
    probeInventorySqlIdentity(
      ctx,
      async () => [{ id: "l", seller_id: "foreign", member_id: "m" }],
      db,
    ),
  );
  assert.equal(calls, 0);
  await assert.rejects(probeInventorySqlIdentity({ ...ctx, permissions: {} }, async () => [], db));
  assert.equal(calls, 0);
});
