import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { inUseMessage, sizeTypeNameProblem, usageSummary } from "../src/lib/codifier-rules.ts";

// Each simulated workflow writes down its name and what it was asked to do.
const WORKFLOWS = [
  "deleteProductAttributesWorkflow",
  "updateProductAttributesWorkflow",
  "deleteProductAttributeValuesWorkflow",
  "updateProductAttributeValuesWorkflow",
  "upsertProductAttributeValuesWorkflow",
]
  .map((name) => `export const ${name}=scope=>({run:({input})=>scope.ran("${name}",input)});`)
  .join("");
const hooks = registerHooks({
  resolve(name, context, next) {
    if (/\/commerce-api\/src\//.test(context.parentURL ?? "")) {
      if (name === "@mercurjs/core/workflows")
        return next(`data:text/javascript,${encodeURIComponent(WORKFLOWS)}`, context);
      if (name.startsWith(".") && !name.endsWith(".ts")) return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const admin = "../src/api/admin";
const list = await import(`${admin}/agestyles/codifiers/attributes/[id]/route.ts`);
const value = await import(
  `${admin}/agestyles/codifiers/attributes/[id]/values/[value_id]/route.ts`
);
const family = await import(`${admin}/catalog-families/[id]/route.ts`);
hooks.deregister();

const lists = () => [
  {
    id: "pattr_shoes",
    name: "Talla de calzado",
    product_id: null,
    metadata: { agestyles_codifier: "size" },
    values: [
      { id: "pattrval_40", name: "40", handle: "40" },
      { id: "pattrval_41", name: "41", handle: "41" },
    ],
  },
  {
    id: "pattr_brand",
    name: "Marca",
    product_id: null,
    metadata: { agestyles_codifier: "brand" },
    values: [{ id: "pattrval_nike", name: "Nike", handle: "nike" }],
  },
  {
    id: "pattr_local",
    name: "Talla",
    product_id: "prod_1",
    metadata: { agestyles_codifier: "size" },
    values: [],
  },
];

function setup({ used = [], familyProducts = 0, fail, params = {}, body = {} } = {}) {
  const ran = [];
  const services = {
    query: {
      graph: async ({ filters }) => ({
        data: lists().filter((entry) =>
          filters.id ? entry.id === filters.id : entry.product_id === null,
        ),
      }),
    },
    __pg_connection__: {
      raw: async (_, bindings) => ({
        rows: bindings.family ? [{ count: familyProducts }] : used,
      }),
    },
    agestylesCatalogPim: {
      retrieveFamily: async (id) => ({ id, name: "Calzado" }),
      updateFamily: async (id, change) => (ran.push(["updateFamily", change]), { id, ...change }),
      deleteFamily: async (id) => void ran.push(["deleteFamily", id]),
    },
  };
  return {
    ran,
    req: {
      params,
      body,
      auth_context: { actor_type: "user", actor_id: "user_1" },
      scope: {
        resolve: (key) => services[key],
        ran: async (name, input) => {
          if (fail) throw new Error(fail);
          ran.push([name, input]);
        },
      },
    },
    res: {
      json(data) {
        this.data = data;
      },
    },
  };
}
const shoes = { id: "pattr_shoes" };
const size = { ...shoes, value_id: "pattrval_40" };
const uses = (...pairs) => pairs.map(([value_id, product_id]) => ({ value_id, product_id }));

test("El uso cuenta cada producto una vez, en total y por talla", () => {
  assert.deepEqual(usageSummary(uses(["a", "1"], ["a", "1"], ["b", "1"], ["b", "2"])), {
    products: 2,
    values: { a: 1, b: 2 },
  });
  assert.match(inUseMessage(1, "la"), /^La usa 1 producto: no se puede eliminar/);
  assert.match(inUseMessage(3, "lo"), /^Lo usan 3 productos.*ofrecerlo\.$/);
  assert.equal(sizeTypeNameProblem("Talla de anillo"), null);
  for (const name of ["", "Talla", "Anillos"]) assert.match(sizeTypeNameProblem(name), /«Talla»/);
});

test("Lo que usa un producto no se borra y se explica cuántos", async () => {
  const used = uses(["pattrval_40", "p1"], ["pattrval_40", "p2"]);
  const one = setup({ used, params: size });
  await assert.rejects(value.DELETE(one.req, one.res), /La usan 2 productos/);
  const type = setup({ used, params: shoes });
  await assert.rejects(list.DELETE(type.req, type.res), /Lo usan 2 productos/);
  const fam = setup({ familyProducts: 1, params: { id: "cafam_1" } });
  await assert.rejects(family.DELETE(fam.req, fam.res), /La usa 1 producto/);
  assert.deepEqual([...one.ran, ...type.ran, ...fam.ran], []);
});

test("Lo que no usa nadie se borra, aunque se use otra talla de la lista", async () => {
  const one = setup({ used: uses(["pattrval_41", "p1"]), params: size });
  await value.DELETE(one.req, one.res);
  assert.deepEqual(one.ran, [["deleteProductAttributeValuesWorkflow", { ids: ["pattrval_40"] }]]);
  const brand = setup({ params: { id: "pattr_brand", value_id: "pattrval_nike" } });
  await value.DELETE(brand.req, brand.res);
  assert.equal(brand.ran.length, 1);
  const type = setup({ params: shoes });
  await list.DELETE(type.req, type.res);
  assert.deepEqual(type.ran, [["deleteProductAttributesWorkflow", { ids: ["pattr_shoes"] }]]);
  const fam = setup({ params: { id: "cafam_1" } });
  await family.DELETE(fam.req, fam.res);
  assert.deepEqual(fam.ran, [["deleteFamily", "cafam_1"]]);
});

test("Solo Administración, y solo las listas de Codificadores", async () => {
  for (const [route, params] of [
    [list.GET, shoes],
    [list.POST, shoes],
    [list.DELETE, shoes],
    [value.POST, size],
    [value.DELETE, size],
    [family.POST, { id: "cafam_1" }],
    [family.DELETE, { id: "cafam_1" }],
  ]) {
    const { req, res, ran } = setup({ params, body: { name: "Talla de zapato" } });
    req.auth_context = { actor_type: "member", actor_id: "mem_1" };
    await assert.rejects(route(req, res), /Solo Administración/);
    assert.deepEqual(ran, []);
  }
  // The attribute of one product, the list of brands as a whole and a value already gone.
  for (const [route, params] of [
    [list.DELETE, { id: "pattr_local" }],
    [list.DELETE, { id: "pattr_brand" }],
    [value.DELETE, { ...shoes, value_id: "pattrval_nike" }],
  ]) {
    const { req, res, ran } = setup({ params });
    await assert.rejects(route(req, res), { type: "not_found" });
    assert.deepEqual(ran, []);
  }
});

test("Una talla cambia de nombre solo si no la usa nadie, y queda enlazada a su opción", async () => {
  const used = setup({ used: uses(["pattrval_40", "p1"]), params: size, body: { name: "40.5" } });
  await assert.rejects(value.POST(used.req, used.res), /no se puede cambiar su nombre/);
  const repeated = setup({ params: size, body: { name: " 41 " } });
  await assert.rejects(value.POST(repeated.req, repeated.res), /ya está en la lista/);
  assert.deepEqual([...used.ran, ...repeated.ran], []);

  const free = setup({ params: size, body: { name: " 40.5 " } });
  await value.POST(free.req, free.res);
  assert.deepEqual(free.ran, [
    [
      "upsertProductAttributeValuesWorkflow",
      { attribute_id: "pattr_shoes", values: [{ id: "pattrval_40", name: "40.5" }] },
    ],
    [
      "updateProductAttributeValuesWorkflow",
      {
        selector: { id: "pattrval_40", attribute_id: "pattr_shoes" },
        update: { handle: "405" },
      },
    ],
  ]);
});

test("El tipo de talla y la familia cambian de nombre aunque se usen", async () => {
  const type = setup({
    used: uses(["pattrval_40", "p1"]),
    params: shoes,
    body: { name: "Talla de zapato" },
  });
  await list.POST(type.req, type.res);
  assert.deepEqual(type.ran[0][1].update, { name: "Talla de zapato" });
  const wrong = setup({ params: shoes, body: { name: "Zapatos" } });
  await assert.rejects(list.POST(wrong.req, wrong.res), /Escribe «Talla»/);
  const fam = setup({ familyProducts: 4, params: { id: "cafam_1" }, body: { name: " Zapatos " } });
  await family.POST(fam.req, fam.res);
  assert.deepEqual(fam.ran, [["updateFamily", { name: "Zapatos" }]]);
});

test("Si Medusa frena el borrado, el motivo sale en español", async () => {
  const { req, res } = setup({
    params: size,
    fail: "Cannot delete product option values that are associated with products.",
  });
  await assert.rejects(value.DELETE(req, res), /Todavía depende de ella/);
});
