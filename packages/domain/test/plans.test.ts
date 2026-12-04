import assert from "node:assert/strict";
import {
  INITIAL_PLANS,
  MODULE_KEYS,
  PlanError,
  checkLimit,
  moduleForVendorPath,
  moduleForVendorRequest,
  parseAssignment,
  parsePlan,
  planIdFrom,
  readAssignment,
  readPlans,
  resolveAccess,
  upsertPlan,
} from "../src/plans.ts";

/** Run with `node test/plans.test.ts` (Node 24 strips the types). */

assert.equal(planIdFrom("Plan Básico"), "plan-basico");
assert.equal(moduleForVendorPath("/vendor/agestyles/coupons"), "coupons");
assert.equal(moduleForVendorPath("/vendor/agestyles/commission-rules/abc"), "sales_agents");
assert.equal(moduleForVendorPath("/vendor/agestyles/pos?x=1"), "pos");
assert.equal(moduleForVendorPath("/vendor/agestyles/store-info"), null);
assert.equal(moduleForVendorPath("/vendor/products"), null);
// A route name that only starts like a module's is not that module.
assert.equal(moduleForVendorPath("/vendor/agestyles/coupons-extra"), null);

// Reading the sales mode is free (the share screen shows it); changing it needs the module.
assert.equal(moduleForVendorRequest("GET", "/vendor/agestyles/sales-mode"), null);
assert.equal(moduleForVendorRequest("POST", "/vendor/agestyles/sales-mode"), "whatsapp_catalog");
assert.equal(moduleForVendorRequest("GET", "/vendor/agestyles/coupons"), "coupons");

const basic = parsePlan({
  name: "Básico",
  price_usd: "3",
  modules: ["coupons", "delivery", "nope"],
  limits: { products: "700", images_per_product: 2, members: "" },
});
assert.deepEqual(basic, {
  id: "basico",
  name: "Básico",
  description: "",
  price_usd: 3,
  modules: ["delivery", "coupons"],
  limits: { products: 700, images_per_product: 2, members: null },
  archived: false,
});
assert.throws(() => parsePlan({ name: "" }), PlanError);
assert.throws(() => parsePlan({ name: "Completo" }), PlanError);
assert.throws(() => parsePlan({ name: "X", price_usd: -1 }), PlanError);
assert.throws(() => parsePlan({ name: "X", limits: { products: 2.5 } }), PlanError);

const premium = parsePlan({ name: "Premium", modules: MODULE_KEYS, price_usd: 6 });
const plans = upsertPlan(upsertPlan([], basic), premium);
assert.equal(plans.length, 2);
assert.equal(upsertPlan(plans, { ...basic, price_usd: 4 })[0]!.price_usd, 4);
assert.deepEqual(readPlans([basic, { name: "" }, basic, "x"]), [basic]);

// No plan: everything, no limits.
const none = resolveAccess(plans, null);
assert.equal(none.unrestricted, true);
assert.deepEqual(none.modules, MODULE_KEYS);
assert.equal(none.limits.products, null);

// Plan with one module added, one removed and one limit changed.
const assignment = parseAssignment(
  {
    plan_id: "basico",
    add: ["pos", "coupons"],
    remove: ["delivery", "analytics"],
    limits: { products: 1000 },
    ends_at: "2027-01-31",
  },
  plans,
);
assert.deepEqual(assignment.add, ["pos"]);
assert.deepEqual(assignment.remove, ["delivery"]);
const access = resolveAccess(plans, assignment);
assert.equal(access.unrestricted, false);
assert.deepEqual(access.modules, ["coupons", "pos"]);
assert.deepEqual(access.limits, { products: 1000, images_per_product: 2, members: null });
assert.throws(() => parseAssignment({ plan_id: "otro" }, plans), PlanError);
assert.throws(
  () => parseAssignment({ plan_id: "basico" }, [{ ...basic, archived: true }]),
  PlanError,
);

// Stored form round trip, and a store whose plan was deleted keeps everything.
assert.deepEqual(readAssignment(JSON.parse(JSON.stringify(assignment))), assignment);
assert.equal(readAssignment({}), null);
assert.equal(resolveAccess([premium], assignment).unrestricted, true);

assert.deepEqual(checkLimit(access, "products", 999), { ok: true });
const full = checkLimit(access, "products", 1000);
assert.equal(full.ok, false);
assert.match((full as { message: string }).message, /Básico permite hasta 1000 productos/);
assert.deepEqual(checkLimit(access, "members", 50), { ok: true });

// The approved plans are valid input for the administration form, unchanged by parsing.
for (const plan of INITIAL_PLANS) {
  assert.deepEqual(parsePlan(plan), { ...plan, archived: false }, plan.name);
}
assert.deepEqual(
  INITIAL_PLANS.map((plan) => plan.price_usd),
  [0, 3, 6, 12, 0],
);

console.log("plans: ok");
