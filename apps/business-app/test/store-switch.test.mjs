import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(/^\.\.?\/[\w-]+$/.test(name) ? `${name}.ts` : name, context),
});
const { storeSections } = await import("../lib/sections.ts");
const { isTab, sameSection, sectionOf } = await import("../lib/store-switch.ts");
hooks.deregister();

const owner = { is_owner: true };
const warehouse = {
  role_id: "role_seller_inventory_management",
  permissions: { inventory_items: "edit" },
};

test("another store opens on the same section when that person has it there", () => {
  const here = storeSections(owner, true);
  const there = storeSections(warehouse, true);
  const at = (path) => sameSection(sectionOf(path, here), there)?.href ?? null;
  assert.equal(at("/movements"), "/movements");
  assert.equal(at("/inventory"), "/(tabs)/inventory");
  assert.equal(at("/store-payment"), null, "the warehouse does not see how the store is paid");
  assert.equal(at("/settings"), null, "a page outside the menu");
});

test("a page of one record leads to its section, not to the other store's record", () => {
  const all = storeSections(owner, true);
  assert.equal(sectionOf("/store-customer", all)?.href, "/store-customers");
  assert.equal(sectionOf("/cup-prices", all)?.href, "/store-currency");
  assert.equal(sectionOf("/", all)?.href, "/(tabs)");
});

test("only the tabs stay open behind", () => {
  for (const path of ["", "/", "/orders", "/team", "/more"]) assert.equal(isTab(path), true, path);
  for (const path of ["/store-info", "/movements", "/admin/pedidos"])
    assert.equal(isTab(path), false, path);
});
