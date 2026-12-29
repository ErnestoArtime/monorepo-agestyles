import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { Modules } from "@medusajs/framework/utils";

const data = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
/** What the route asks of Mercur and of the database, replaced by an in-memory store. */
const lab = (globalThis.lab = {
  products: [],
  offers: 0,
  limit: 10,
  taken: [],
  variants: [{ id: "v", title: "Única" }],
});
const STUBS = {
  "@mercurjs/core/api/vendor/products/validators": `import { z } from "zod";
    export const VendorCreateProduct = () => z.object({ title: z.string(), variants: z.array(z.any()).optional() }).strict();`,
  "@mercurjs/core/workflows": `export const createProductsWorkflow = () => ({ run: async ({ input }) => {
    await new Promise((done) => setTimeout(done, 5));
    const product = { id: "prod_" + (lab.products.length + 1), ...input.products[0] };
    lab.products.push(product); return { result: [product] }; } });`,
  "/lib/product-ownership": `export const runsStore = async () => true;`,
  "/lib/storefront-catalog": `export const clearCatalogCache = () => {};`,
  "/lib/color-list": `export const prepareColors = async (_s, names) => ({ id: "pattr_color", name: "Color", names, value_ids: names });`,
  "/lib/plans": `export const requireProductCreationWithinPlan = async () => {
    if (lab.products.length >= lab.limit) throw new Error("Tu plan permite hasta " + lab.limit); };`,
  "/lib/catalog-family-resolution": `export const resolveFamilyVersion = async () => null; export const validateSpecifications = async () => ({});`,
  "/lib/product-sale": `export const requireContactToOffer = async () => { if (lab.noContact) throw new Error("WhatsApp"); };
    export const readSale = async (_s, _i, id) => [{ variant_id: "v", price: lab.products.find((p) => p.id === id).price ?? null }];
    export const applySale = async (_s, _a, { id }, rows) => { for (const row of rows) { lab.offers += 1; Object.assign(lab.products.find((p) => p.id === id), row); } };`,
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const stub = Object.keys(STUBS).find((name) => specifier.endsWith(name));
    // The stubs of data: URLs cannot find packages; zod is the only one they use.
    if (specifier === "zod" && context.parentURL?.startsWith("data:"))
      return next(specifier, { ...context, parentURL: import.meta.url });
    if (stub) return { shortCircuit: true, url: data(STUBS[stub]) };
    if (
      /^\.\.?\//.test(specifier) &&
      !/\.\w+$/.test(specifier) &&
      !/node_modules|\/dist\//.test(context.parentURL ?? "")
    )
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { POST } = await import("../src/api/vendor/agestyles/products/route.ts");
const { reserveAdminReading } = await import("../src/lib/ai-studio.ts");
const { categoryOptions, lowestPrice } = await import("../src/lib/product-aids-rules.ts");
hooks.deregister();

/** A lock that really makes the second one wait, like the server's. */
function locking() {
  let last = Promise.resolve();
  return {
    execute: (_key, job) => {
      const run = last.then(job);
      last = run.catch(() => undefined);
      return run;
    },
  };
}

function create(
  body,
  permissions = { products: "manage", offers: "manage" },
  scope = create.scope,
) {
  let answer;
  const res = { status: () => res, json: (value) => (answer = value) };
  return POST(
    {
      body: { title: "Tenis", variants: [{ title: "Única" }], ...body },
      scope,
      permissions,
      permissions_enforced: true,
      seller_context: { seller_id: "sel_1" },
      auth_context: { actor_id: "mem_1" },
    },
    res,
  ).then(() => answer.product);
}
const lock = locking();
create.scope = {
  resolve: (key) =>
    key === Modules.LOCKING
      ? lock
      : {
          graph: async ({ entity, filters }) => ({
            data:
              entity === "product_variant"
                ? filters.sku
                  ? lab.taken
                  : lab.variants
                : lab.products.filter((product) =>
                    filters.metadata
                      ? product.metadata?.agestyles_request_id ===
                        filters.metadata.agestyles_request_id
                      : product.handle === filters.handle,
                  ),
          }),
        },
};
const attempt = { request_id: "intento-0001", draft: true, sale: { price: 12.5, stock: 3 } };

test("a double tap creates one draft with one price", async () => {
  const [first, second] = await Promise.all([create(attempt), create(attempt)]);
  assert.equal(first.id, second.id);
  assert.equal(first.status, "draft");
  assert.equal(lab.products.length, 1);
  assert.equal(lab.offers, 1);
  assert.deepEqual([lab.products[0].price, lab.products[0].stock], [12.5, 3]);
});

test("a retry finishes the price that failed and never changes one already there", async () => {
  delete lab.products[0].price;
  await create(attempt);
  assert.equal(lab.offers, 2);
  await create({ ...attempt, sale: { price: 99 } });
  assert.equal(lab.products[0].price, 12.5);
});

test("nothing is created without the right to set prices, a contact or a valid price", async () => {
  const other = { ...attempt, request_id: "intento-0002" };
  await assert.rejects(create(other, { products: "edit" }), /precios/);
  await assert.rejects(create(other, { products: "view", offers: "manage" }), /crear productos/);
  await assert.rejects(create({ ...other, sale: { price: 0 } }), /precio debe ser/);
  await assert.rejects(create({ ...other, sale: { price: 5, stock: 1.5 } }), /existencias/);
  await assert.rejects(create({ ...other, request_id: "x" }), /Revisa los datos/);
  lab.noContact = true;
  await assert.rejects(create(other), /WhatsApp/);
  lab.noContact = false;
  assert.equal(lab.products.length, 1);
});

test("sizes and colours are created at once, each variant with its own price", async () => {
  const before = lab.products.length;
  const variants = ["Azul", "Rojo"].map((color) => ({
    title: `S / ${color}`,
    options: { "Talla de camiseta": "S", Color: color },
  }));
  const body = {
    request_id: "intento-colores",
    draft: true,
    colors: ["Azul", "Rojo"],
    variants,
    sales: [
      { title: "S / Azul", price: 10, stock: 2 },
      { title: "S / Rojo", price: 11 },
    ],
  };
  await assert.rejects(create({ ...body, colors: ["Azul"] }), /color de cada variante/);
  await assert.rejects(create({ ...body, variants: [variants[0], variants[0]] }), /iguales/);
  await assert.rejects(
    create({ ...body, sales: [{ title: "M / Azul", price: 10 }] }),
    /ninguna variante/,
  );
  lab.taken = [{ sku: "A-1" }];
  await assert.rejects(
    create({ ...body, variants: variants.map((v, i) => ({ ...v, sku: `A-${i}` })) }),
    /A-1.*otro producto/,
  );
  lab.taken = [];
  assert.equal(lab.products.length, before);
  lab.variants = variants.map(({ title }) => ({ id: title === "S / Azul" ? "v" : "w", title }));
  await create(body);
  const [product] = lab.products.slice(-1);
  assert.deepEqual(product.attributes, [{ id: "pattr_color", value_ids: ["Azul", "Rojo"] }]);
  assert.deepEqual([product.variant_id, product.price, product.stock], ["v", 10, 2]);
  lab.variants = [{ id: "v", title: "Única" }];
  lab.products.pop();
});

test("the plan's limit holds with several at once, and the usual creation still publishes", async () => {
  lab.limit = 2;
  const results = await Promise.allSettled(
    ["a", "b", "c"].map((id) => create({ request_id: `intento-limite-${id}`, draft: true })),
  );
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  lab.limit = 10;
  assert.equal((await create({})).status, "published");
  assert.equal((await create({}, { products: "edit" })).status, "proposed");
});

test("the administration has its own daily limit of readings", async () => {
  process.env.AGESTYLES_AI_ADMIN_DAILY_LIMIT = "2";
  const saved = [];
  const ai = {
    listAndCountAiRequests: async ({ seller_id }) => [
      [],
      saved.filter((row) => row.seller_id === seller_id).length,
    ],
    createAiRequests: async (row) => (saved.push(row), { id: `aireq_${saved.length}` }),
  };
  const req = {
    auth_context: { actor_id: "user_1" },
    scope: { resolve: (key) => (key === Modules.LOCKING ? locking() : ai) },
  };
  assert.equal((await reserveAdminReading(req)).left, 1);
  assert.equal((await reserveAdminReading(req)).left, 0);
  await assert.rejects(reserveAdminReading(req), /2 catálogos/);
  assert.ok(saved.every((row) => row.seller_id === "agestyles_admin"));
});

test("only real, visible categories are offered, with their path", () => {
  assert.deepEqual(
    categoryOptions([
      { id: "b", name: "Calzado", parent_category_id: "a" },
      { id: "a", name: "Moda" },
      { id: "c", name: "Oculta", is_active: false },
      { id: "d", name: "Interna", is_internal: true },
    ]),
    [
      { id: "a", path: "Moda" },
      { id: "b", path: "Moda › Calzado" },
    ],
  );
});

test("the announced price is the cheapest unconditional one", () => {
  const usd = (amount, more = {}) => ({ id: "p", amount, currency_code: "usd", ...more });
  const offers = [
    { id: "o1", prices: [usd(20), usd(5, { min_quantity: 10 })] },
    { id: "o2", prices: [usd(12)] },
    { id: "o3", prices: null },
  ];
  assert.deepEqual(lowestPrice(offers), { offerId: "o2", usd: 12, from: true });
  assert.equal(lowestPrice([offers[1]]).from, false);
  assert.equal(lowestPrice([offers[1]], new Map([["o2", 9]])).usd, 9);
  assert.equal(lowestPrice([offers[2]]), null);
});
