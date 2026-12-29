import assert from "node:assert/strict";
import { test } from "node:test";
import {
  listStorePlans,
  planModuleGate,
  productCreateLimit,
  readStoreAccess,
  storeHasModule,
} from "../src/lib/plans.ts";

const basic = {
  id: "basico",
  name: "Básico",
  description: "",
  price_usd: 3,
  modules: ["coupons"],
  limits: { products: 2, images_per_product: 1, members: null },
  archived: false,
};

/** A container whose query answers the base store, sellers and their products. */
function scopeWith({ plans = [basic], sellers = [] } = {}) {
  const query = {
    graph: async ({ entity, filters }) => {
      if (entity === "store")
        return { data: [{ id: "store_1", metadata: { agestyles_plans: plans } }] };
      if (entity === "product_change_action") {
        const owner = sellers.find((s) => s.id === filters?.product_change?.created_by);
        return { data: (owner?.products ?? []).map((p) => ({ product_id: p.id })) };
      }
      if (entity === "product")
        return {
          data: sellers.flatMap((s) => s.products).filter((p) => filters.id.includes(p.id)),
        };
      if (entity === "seller") {
        const rows = filters?.id ? sellers.filter((s) => s.id === filters.id) : sellers;
        return { data: rows };
      }
      return { data: [] };
    },
  };
  return { resolve: () => query };
}

const withPlan = {
  id: "sel_1",
  name: "Uno",
  status: "open",
  metadata: { agestyles_plan: { plan_id: "basico", add: [], remove: [], limits: {} } },
  products: [{ id: "p1" }, { id: "p2" }],
};
const withoutPlan = { id: "sel_2", name: "Dos", status: "open", metadata: {}, products: [] };

/** Runs a middleware and returns what it passed to `next`. */
const run = (middleware, req) =>
  new Promise((resolve) => middleware(req, {}, (error) => resolve(error ?? null)));

test("a store without a plan keeps every module", async () => {
  const scope = scopeWith({ sellers: [withoutPlan] });
  const access = await readStoreAccess(scope, "sel_2");
  assert.equal(access.unrestricted, true);
  assert.equal(await storeHasModule(scope, "sel_2", "pos"), true);
});

test("a module outside the plan answers not allowed, in Spanish", async () => {
  const scope = scopeWith({ sellers: [withPlan] });
  const req = {
    scope,
    originalUrl: "/vendor/agestyles/pos",
    seller_context: { seller_id: "sel_1" },
  };
  const error = await run(planModuleGate, req);
  assert.equal(error?.type, "forbidden");
  assert.match(error.message, /Punto de venta.*no está incluido/);
  const allowed = await run(planModuleGate, { ...req, originalUrl: "/vendor/agestyles/coupons" });
  assert.equal(allowed, null);
  // The base of the platform is never gated.
  const base = await run(planModuleGate, { ...req, originalUrl: "/vendor/agestyles/store-info" });
  assert.equal(base, null);
});

test("the gate refuses instead of passing when the store is unknown", async () => {
  const scope = scopeWith({ sellers: [withPlan] });
  const error = await run(planModuleGate, { scope, originalUrl: "/vendor/agestyles/pos" });
  assert.equal(error?.type, "unauthorized");
});

test("product and photo limits are checked when adding", async () => {
  const scope = scopeWith({ sellers: [withPlan] });
  const full = await run(productCreateLimit, {
    scope,
    seller_context: { seller_id: "sel_1" },
    body: {},
  });
  assert.equal(full?.type, "forbidden");
  assert.match(full.message, /hasta 2 productos/);
  const room = scopeWith({ sellers: [{ ...withPlan, products: [] }] });
  const photos = await run(productCreateLimit, {
    scope: room,
    seller_context: { seller_id: "sel_1" },
    body: { images: [{ url: "a" }, { url: "b" }] },
  });
  assert.match(photos?.message ?? "", /1 fotos por producto/);
  assert.equal(
    await run(productCreateLimit, {
      scope: room,
      seller_context: { seller_id: "sel_1" },
      body: { images: [{ url: "a" }] },
    }),
    null,
  );
});

test("the administration sees every store with its plan", async () => {
  const { plans, stores } = await listStorePlans(scopeWith({ sellers: [withPlan, withoutPlan] }));
  assert.equal(plans.length, 1);
  assert.deepEqual(
    stores.map((store) => [store.name, store.access.plan.name]),
    [
      ["Dos", "Completo"],
      ["Uno", "Básico"],
    ],
  );
});
