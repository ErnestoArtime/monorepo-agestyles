import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { brandUpdate } from "../src/lib/product-brands.ts";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.endsWith("/brands/route.ts")) {
      if (name === "@mercurjs/core/workflows")
        return next(
          "data:text/javascript,export const createProductAttributeValuesWorkflow=scope=>scope.workflow",
          context,
        );
      if (name.startsWith(".")) return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const { GET, POST } = await import("../src/api/vendor/agestyles/brands/route.ts");
hooks.deregister();
function setup() {
  const values = Array.from({ length: 42 }, (_, i) => ({
    id: String(i),
    name: "Marca " + i,
    is_active: i !== 0,
  }));
  const list = { id: "marca", name: "Marca", is_active: true, is_variant_axis: false, values };
  const calls = [];
  const scope = {
    resolve: () => ({
      graph: async () => ({ data: [{ ...list, id: "other", product_id: "p" }, list] }),
      listSellerMembers: async () => [{ seller_id: "s", member_id: "m", is_owner: true }],
      execute: (_, fn) => fn(),
    }),
    workflow: {
      run: async ({ input }) => {
        calls.push(input);
        return { result: [{ ...input.values[0], id: "new" }] };
      },
    },
  };
  const req = {
    scope,
    seller_context: { seller_id: "s" },
    auth_context: { actor_id: "m" },
    permissions_enforced: true,
    permissions: { products: "manage" },
    body: { name: " Lefties " },
  };
  const res = {
    json(data) {
      this.data = data;
    },
  };
  return { req, res, calls };
}
test("Lista global completa, sin marcas desactivadas ni locales", async () => {
  const { req, res } = setup();
  await GET(req, res);
  assert.equal(res.data.attribute.id, "marca");
  assert.equal(res.data.attribute.values.length, 41);
  assert.equal(res.data.attribute.values.at(-1).name, "Marca 41");
  assert.deepEqual(await brandUpdate(req.scope, "41"), { id: "marca", value_ids: ["41"] });
  assert.deepEqual(await brandUpdate(req.scope, null), { id: "marca", value_ids: [] });
  for (const id of ["0", "missing"]) await assert.rejects(brandUpdate(req.scope, id), /activa/);
});
test("Añadir solo la nueva marca y reutilizar las coincidencias", async () => {
  const { req, res, calls } = setup();
  await POST(req, res);
  assert.deepEqual(res.data.value, { id: "new", name: "Lefties" });
  assert.equal(calls[0].attribute_id, "marca");
  assert.equal(calls[0].values.length, 1);
  req.body.name = " MARCA  41 ";
  await POST(req, res);
  assert.equal(res.data.value.id, "41");
  req.body.name = "Marca 0";
  await assert.rejects(POST(req, res), /desactivada/);
  assert.equal(calls.length, 1);
});
test("Exige permisos comprobados y titular de la tienda", async () => {
  const { req, res, calls } = setup();
  req.permissions_enforced = false;
  await assert.rejects(POST(req, res), /rol/);
  req.permissions_enforced = true;
  req.permissions.products = "edit";
  await assert.rejects(POST(req, res), /propietario/);
  req.permissions.products = "manage";
  req.seller_context.seller_id = "otra";
  await assert.rejects(POST(req, res), /propietario/);
  assert.equal(calls.length, 0);
});
