import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { MedusaError } from "@medusajs/framework/utils";

const ran = [];
globalThis.adminProductsRan = ran;
const WORKFLOWS = [
  "updateProductsWorkflow",
  "recordProductAuditChangeWorkflow",
  "updateProductAttributesOnProductWorkflow",
]
  .map(
    (name) =>
      `export const ${name}=()=>({run:async({input})=>{globalThis.adminProductsRan.push(["${name}",input]);return {result:{}}}});`,
  )
  .join("");
const STUBS = {
  "./notifications": `export const notifySafely=(_n,run)=>run();
    export const notifySellerMembers=async(_s,input)=>{globalThis.adminProductsRan.push(["notify",input])};`,
  "./product-sale": `export const readSale=async()=>[];
    export const publishProduct=async(_s,...args)=>{globalThis.adminProductsRan.push(["publishProduct",args])};`,
  "./product-brands": `export const brandList=async()=>null;export const productBrand=async()=>null;export const brandUpdate=async()=>({id:"b"});`,
  "./product-category": `export const categoryEdit=async(_s,_m,id)=>({category:{id,name:"Calzado"},metadata:{catalog_family_id:""}});`,
  "./storefront-catalog": `export const clearCatalogCache=()=>{};`,
  "./plans": `export const HIDDEN_FLAG="agestyles_hidden_by_plan";`,
  "./catalog-family-resolution": `export const resolveFamilyVersion=async()=>null;`,
};
const js = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
registerHooks({
  resolve(name, context, next) {
    if (/\/commerce-api\/src\//.test(context.parentURL ?? "")) {
      if (STUBS[name]) return next(js(STUBS[name]), context);
      if (/core\/workflows$|core-flows$/.test(name)) return next(js(WORKFLOWS), context);
      if (/sanitize-rich-text$/.test(name))
        return next(js("export const sanitizeNullableRichText=(v)=>v||null;"), context);
      if (name.startsWith(".") && !name.endsWith(".ts")) return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const { parseProductQuery, saleByProduct, visibilityStep } =
  await import("../src/lib/admin-products-rules.ts");
const { assertNotWithdrawn, readWithdrawal } = await import("../src/lib/product-withdrawal.ts");
const { changeAdminVisibility, editAdminProduct } = await import("../src/lib/admin-products.ts");
const { moveCategoryProducts } = await import("../src/lib/category-move.ts");
const { NOT_ALLOWED, INVALID_DATA } = MedusaError.Types;

test("a store cannot publish what the administration withdrew, and reads why", () => {
  const mark = { reason: "Es una copia", at: "x", by: "user_1", was: "published" };
  assert.throws(() => assertNotWithdrawn({ agestyles_withdrawn: mark }), {
    type: NOT_ALLOWED,
    message: /Es una copia/,
  });
  // An empty value is how Medusa removes a key.
  for (const metadata of [null, {}, { agestyles_withdrawn: "" }]) assertNotWithdrawn(metadata);
  assert.equal(readWithdrawal({ agestyles_withdrawn: mark }).was, "published");
});

test("withdrawing and putting back end the same when they are repeated", () => {
  const step = (action, status, withdrawn = null, hiddenByPlan = false) =>
    visibilityStep(action, { status, withdrawn, hiddenByPlan });
  assert.deepEqual(step("withdraw", "published"), { changes: true, to: "draft", was: "published" });
  assert.equal(step("withdraw", "draft", null, true).was, "published");
  assert.deepEqual(step("withdraw", "draft", { was: "published" }), { changes: false });
  assert.match(step("withdraw", "proposed").problem, /revisión/);
  assert.equal(step("publish", "draft", { was: "published" }).to, "published");
  assert.equal(step("publish", "draft", { was: "draft" }).to, "draft");
  assert.deepEqual(step("publish", "published"), { changes: false });
  assert.equal(step("publish", "draft").to, "sale");
  assert.match(step("publish", "draft", null, true).problem, /plan/);
});

test("the list says from which price, how many units are left and the SKUs", () => {
  const offer = (sku, price, available) => ({ product_id: "prod_1", sku, price, available });
  const sales = saleByProduct([
    offer("A-1", 7, null),
    offer("A-2", 5.5, 3),
    offer("A-2", null, 2),
    { ...offer(null, null, null), product_id: "prod_2" },
  ]);
  assert.deepEqual(sales.get("prod_1"), { from: 5.5, to: 7, available: 5, skus: ["A-1", "A-2"] });
  // Units nobody wrote down are not «0».
  assert.deepEqual(sales.get("prod_2"), { from: null, to: null, available: null, skus: [] });
});

test("the filters of the list are validated", () => {
  const found = parseProductQuery({
    q: " Pañal ",
    tienda: "sel_1",
    categoria: "none",
    estado: "withdrawn",
  });
  assert.deepEqual(
    [found.q, found.seller, found.category, found.state],
    ["panal", "sel_1", "none", "withdrawn"],
  );
  for (const wrong of [{ tienda: "x" }, { categoria: "' or 1=1" }, { estado: "constructor" }])
    assert.throws(() => parseProductQuery(wrong), { type: INVALID_DATA });
});

function scopeWith(product) {
  const services = {
    locking: { execute: (_key, run) => run() },
    query: {
      graph: async ({ entity }) => ({
        data: {
          product: [product],
          product_seller: [{ seller_id: "sel_1" }],
          product_change_action: [],
          product_category: [
            {
              id: "pcat_a",
              products: [
                { id: "prod_1", metadata: {}, categories: [{ id: "pcat_a" }, { id: "pcat_c" }] },
              ],
            },
            { id: "pcat_b", products: [] },
          ],
        }[entity],
      }),
    },
    __pg_connection__: {
      raw: async () => ({ rows: [{ id: "sel_1", name: "Moda", status: "open" }] }),
    },
  };
  return { resolve: (key) => services[key] };
}
const live = {
  id: "prod_1",
  title: "Gorra",
  status: "published",
  metadata: {},
  categories: [{ id: "pcat_a" }],
};

test("withdrawing keeps the reason, stops the plan from publishing it and tells the store", async () => {
  ran.length = 0;
  await assert.rejects(
    changeAdminVisibility(scopeWith(live), "user_1", "prod_1", "withdraw", " "),
    {
      type: INVALID_DATA,
    },
  );
  const result = await changeAdminVisibility(
    scopeWith(live),
    "user_1",
    "prod_1",
    "withdraw",
    "Es una copia",
  );
  assert.deepEqual(result, { id: "prod_1", status: "draft", changed: true });
  const [saved] = ran.find(([name]) => name === "updateProductsWorkflow")[1].products;
  assert.equal(saved.status, "draft");
  assert.equal(saved.metadata.agestyles_withdrawn.reason, "Es una copia");
  assert.equal(saved.metadata.agestyles_hidden_by_plan, "");
  const [, notice] = ran.find(([name]) => name === "notify");
  assert.deepEqual([notice.seller_id, notice.params.reason], ["sel_1", "Es una copia"]);
  // Its store keeps seeing it as a draft.
  assert(
    ran.some(
      ([, input]) =>
        input.actor_id === "sel_1" && input.changes[0].actions[0].action === "PRODUCT_ADD",
    ),
  );

  ran.length = 0;
  const again = { ...live, status: "draft", metadata: saved.metadata };
  assert.equal(
    (await changeAdminVisibility(scopeWith(again), "user_1", "prod_1", "withdraw", "Otra vez"))
      .changed,
    false,
  );
  assert.equal(ran.length, 0);
  assert.equal(
    (await changeAdminVisibility(scopeWith(again), "user_1", "prod_1", "publish")).status,
    "published",
  );
  assert.equal(
    ran.find(([name]) => name === "updateProductsWorkflow")[1].products[0].metadata
      .agestyles_withdrawn,
    "",
  );
});

test("editing writes only what changes", async () => {
  ran.length = 0;
  assert.deepEqual(
    await editAdminProduct(scopeWith(live), "user_1", "prod_1", { title: "Gorra" }),
    { changed: false },
  );
  assert.equal(ran.length, 0);
  await editAdminProduct(scopeWith(live), "user_1", "prod_1", {
    title: "Gorra azul",
    category_id: "pcat_b",
  });
  assert.deepEqual(ran[0][1].products[0], {
    id: "prod_1",
    title: "Gorra azul",
    category_ids: ["pcat_b"],
    metadata: { catalog_family_id: "" },
  });
  await assert.rejects(
    editAdminProduct(scopeWith(live), "user_1", "prod_1", { status: "published" }),
    {
      type: INVALID_DATA,
    },
  );
});

test("moving a category keeps the other categories of its products", async () => {
  ran.length = 0;
  assert.equal(await moveCategoryProducts(scopeWith(live), "pcat_a", "pcat_b"), 1);
  assert.deepEqual(ran[0][1].products[0].category_ids, ["pcat_c", "pcat_b"]);
  await assert.rejects(moveCategoryProducts(scopeWith(live), "pcat_a", "pcat_a"), {
    type: INVALID_DATA,
  });
});
