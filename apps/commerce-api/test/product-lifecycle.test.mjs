import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { familyMetadata } from "../src/lib/product-category-rules.ts";
import { lifecycleStep } from "../src/lib/product-lifecycle-rules.ts";
import { colorPhotos, colorPhotosChange } from "../src/lib/product-photo-colors.ts";
import { openOrdersProblem, retiredMovements } from "../src/lib/retired-stock-rules.ts";

const item = (levels) => ({
  variant_id: "v",
  inventory_item_id: "i",
  seller_id: "shop",
  title: "Camiseta · M",
  sku: "M1",
  levels: levels.map(([stocked, reserved], n) => ({
    location_id: `l${n}`,
    location_name: "Almacén",
    stocked,
    reserved,
  })),
});

test("hiding and archiving end the same when they are repeated", () => {
  const step = (status, archived, action) => lifecycleStep({ status, archived }, action);
  assert.deepEqual(step("published", false, "hide"), { status: "draft", changes: true });
  assert.equal(step("draft", false, "hide").changes, false);
  assert.deepEqual(step("published", false, "archive"), {
    status: "draft",
    archived: true,
    changes: true,
  });
  assert.equal(step("draft", true, "archive").changes, false);
  assert.deepEqual(step("draft", true, "unarchive"), {
    status: "draft",
    archived: false,
    changes: true,
  });
  assert.match(step("proposed", false, "hide").problem, /revisión/);
});

test("retired units leave one «baja» per place, unless an order needs them", () => {
  const items = [
    item([
      [5, 0],
      [0, 0],
    ]),
  ];
  assert.equal(openOrdersProblem(items, []), null);
  const rows = retiredMovements(items, { id: "me", email: "a@b.c" }, "Variante retirada");
  assert.deepEqual(
    rows.map(({ type, delta, quantity_after, location_id, seller_id }) => [
      type,
      delta,
      quantity_after,
      location_id,
      seller_id,
    ]),
    [["baja", -5, 0, "l0", "shop"]],
  );
  assert.match(openOrdersProblem([item([[5, 1]])], []), /1 unidad en pedidos abiertos/);
  assert.match(openOrdersProblem([item([[5, 1]])], [{ quantity: 2 }]), /3 unidades/);
});

test("a new category keeps only the characteristics its family also has", () => {
  const saved = {
    catalog_family_id: "audio",
    catalog_specifications: { material: "Algodón", potencia: "20", corte: "Recto" },
  };
  const fields = [
    { key: "material", type: "text" },
    { key: "corte", type: "select", options: ["Ajustado"] },
  ];
  assert.deepEqual(familyMetadata(saved, { id: "v2", family_id: "ropa", fields }), {
    catalog_family_id: "ropa",
    catalog_family_version_id: "v2",
    catalog_specifications: { material: "Algodón" },
  });
  assert.deepEqual(familyMetadata(saved, { id: "v1", family_id: "audio", fields }), {});
  assert.deepEqual(familyMetadata(saved, null).catalog_specifications, "");
  assert.deepEqual(familyMetadata(null, null), {});
});

test("the colour of a photo is only written when it changes", () => {
  const metadata = { agestyles_color_photos: { a: "Azul" } };
  assert.deepEqual(colorPhotos(metadata), { a: "Azul" });
  assert.deepEqual(colorPhotosChange(metadata, { a: "Azul" }), {});
  assert.deepEqual(colorPhotosChange(metadata, undefined), {});
  assert.deepEqual(colorPhotosChange(metadata, {}), { agestyles_color_photos: "" });
});

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/modules/product-costs"))
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const PRODUCT_COSTS_MODULE='costs'",
      };
    if (specifier.startsWith("./") && context.parentURL?.includes("/src/lib/"))
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { parseCosts, readCosts, saveCosts, seesCosts } = await import("../src/lib/product-costs.ts");
hooks.deregister();

test("what a variant cost is created, changed and removed once", async () => {
  let rows = [];
  const service = {
    listProductCosts: async ({ seller_id, variant_id }) =>
      rows.filter((row) => row.seller_id === seller_id && variant_id.includes(row.variant_id)),
    createProductCosts: async (list) =>
      rows.push(...list.map((row, n) => ({ ...row, id: `c${n}` }))),
    updateProductCosts: async (list) =>
      list.forEach((next) =>
        Object.assign(
          rows.find(({ id }) => id === next.id),
          next,
        ),
      ),
    deleteProductCosts: async (ids) => (rows = rows.filter(({ id }) => !ids.includes(id))),
  };
  const scope = { resolve: () => service };
  const save = (amount) =>
    saveCosts(
      scope,
      { sellerId: "shop", memberId: "me" },
      parseCosts([{ variant_id: "v", amount }], [{ id: "v" }]),
    );
  await save(4.1);
  await save(4.1);
  await save(5.55);
  assert.equal(rows.length, 1);
  assert.deepEqual(await readCosts(scope, "shop", ["v"]), [{ variant_id: "v", amount: 5.55 }]);
  assert.deepEqual(await readCosts(scope, "other", ["v"]), []);
  await save(null);
  assert.equal(rows.length, 0);
  for (const amount of [-1, 1.234, Infinity])
    assert.throws(() => parseCosts([{ variant_id: "v", amount }], [{ id: "v" }]), /Te costó/);
  assert.throws(() => parseCosts([{ variant_id: "x", amount: 1 }], [{ id: "v" }]), /pertenece/);
});

test("only who runs the store or the marketplace sees what things cost", async () => {
  const scope = (member, admin) => ({
    resolve: (key) =>
      key === "seller"
        ? { listSellerMembers: async () => [{ seller_id: "shop", member_id: "me", ...member }] }
        : {
            listAuthIdentities: async () =>
              admin ? [{ app_metadata: { member_id: "me", user_id: "u" } }] : [],
          },
  });
  assert.equal(await seesCosts(scope({ is_owner: true }), "shop", "me"), true);
  assert.equal(
    await seesCosts(scope({ role_id: "role_seller_administration" }), "shop", "me"),
    true,
  );
  assert.equal(await seesCosts(scope({ role_id: "role_seller_products" }), "shop", "me"), false);
  assert.equal(await seesCosts(scope({}, true), "shop", "me"), true);
});
