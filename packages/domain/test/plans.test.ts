import assert from "node:assert/strict";
import {
  addMonths,
  extendAssignment,
  hiddenCount,
  INITIAL_PLANS,
  parsePaymentReport,
  parseRegisteredPayment,
  removePlan,
  payablePlans,
  planCharge,
  planNotice,
  productsToHide,
  trialAssignment,
  unpaidMonth,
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
const today = new Date("2026-12-04T12:00:00Z");
const access = resolveAccess(plans, assignment, today);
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
assert.equal(resolveAccess([premium], assignment, today).unrestricted, true);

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

// --- Running out without paying (approved 4 dic 2026) ---
const gratis = parsePlan(INITIAL_PLANS[0]);
const emprendedor = parsePlan(INITIAL_PLANS[1]);
const real = INITIAL_PLANS.map((plan) => parsePlan(plan));
const paid = {
  ...parseAssignment({ plan_id: "emprendedor", add: ["pos"] }, real),
  ends_at: "2026-12-01T00:00:00.000Z",
};
assert.equal(unpaidMonth(paid.ends_at, new Date("2026-11-30T00:00:00Z")), 0);
assert.equal(unpaidMonth(paid.ends_at, new Date("2026-12-02T00:00:00Z")), 1);
assert.equal(unpaidMonth(paid.ends_at, new Date("2027-01-01T00:00:00Z")), 2);
assert.equal(unpaidMonth(paid.ends_at, new Date("2027-02-15T00:00:00Z")), 3);
const before = resolveAccess(real, paid, new Date("2026-11-30T00:00:00Z"));
assert.equal(before.expired, false);
assert.ok(before.modules.includes("pos"));
const after = resolveAccess(real, paid, new Date("2026-12-02T00:00:00Z"));
assert.equal(after.expired, true);
assert.equal(after.plan.name, "Gratis");
assert.equal(after.expired_plan?.name, "Emprendedor");
assert.deepEqual(after.modules, gratis.modules); // the store's own extras end too
assert.equal(after.limits.products, 20);
// Without a «Gratis» plan the store keeps only the base.
assert.deepEqual(resolveAccess([emprendedor], paid, new Date("2026-12-02T00:00:00Z")).modules, []);

// Hiding: nothing in month 1, half in month 2, all from month 3.
assert.equal(hiddenCount(10, 1), 0);
assert.equal(hiddenCount(11, 2), 6);
assert.equal(hiddenCount(10, 3), 10);
assert.equal(hiddenCount(0, 5), 0);
const candidates = Array.from({ length: 24 }, (_, i) => ({
  id: `p${i}`,
  views: i, // p0 is the least seen
  keep: i === 0,
  created_at: `2026-11-${String(i + 1).padStart(2, "0")}`,
}));
assert.deepEqual(productsToHide(candidates, 20, 1), []);
// 4 above the limit: month 2 hides 2, the least seen that the store did not keep.
assert.deepEqual(productsToHide(candidates, 20, 2), ["p2", "p1"]);
assert.deepEqual(productsToHide(candidates, 20, 3), ["p4", "p3", "p2", "p1"]);
assert.deepEqual(productsToHide(candidates, null, 3), []);

// Paying.
assert.deepEqual(
  payablePlans(real).map((plan) => plan.id),
  ["emprendedor", "negocio"],
);
assert.deepEqual(planCharge(emprendedor, "monthly", 400), { usd: 3, cup: 1200 });
assert.deepEqual(planCharge(emprendedor, "annual", 401.5), { usd: 30, cup: 12045 });
assert.deepEqual(planCharge(emprendedor, "monthly", null), { usd: 3, cup: null });
const report = parsePaymentReport(
  { plan_id: "emprendedor", period: "annual", currency: "cup", reference: " TM-123456 " },
  real,
  400,
  today,
  "pay_1",
);
assert.equal(report.amount, 12000);
assert.equal(report.rate, 400);
assert.equal(report.reference, "TM-123456");
assert.equal(report.status, "pending");
assert.throws(
  () =>
    parsePaymentReport(
      { plan_id: "gratis", period: "monthly", currency: "usd", reference: "abc" },
      real,
      400,
      today,
      "x",
    ),
  PlanError,
);
assert.throws(
  () =>
    parsePaymentReport(
      { plan_id: "emprendedor", period: "monthly", currency: "cup", reference: "abc" },
      real,
      null,
      today,
      "x",
    ),
  PlanError,
);
assert.throws(
  () =>
    parsePaymentReport(
      { plan_id: "emprendedor", period: "monthly", currency: "usd", reference: "" },
      real,
      400,
      today,
      "x",
    ),
  PlanError,
);

assert.equal(addMonths("2027-01-31T10:00:00.000Z", 1), "2027-02-28T10:00:00.000Z");
assert.equal(addMonths("2026-12-04T00:00:00.000Z", 12), "2027-12-04T00:00:00.000Z");
// Paying the same plan before it ends adds to its end and keeps the store's extras…
const running = { ...paid, ends_at: "2026-12-20T00:00:00.000Z" };
const renewed = extendAssignment(running, "emprendedor", 1, today);
assert.equal(renewed.ends_at, "2027-01-20T00:00:00.000Z");
assert.deepEqual(renewed.add, ["pos"]);
// …after it ran out, or for another plan, it starts today without the old extras.
const late = extendAssignment(paid, "emprendedor", 1, today);
assert.equal(late.ends_at, "2027-01-04T12:00:00.000Z");
const other = extendAssignment(running, "negocio", 12, today);
assert.equal(other.ends_at, "2027-12-04T12:00:00.000Z");
assert.deepEqual(other.add, []);

const trial = trialAssignment(today);
assert.equal(trial.plan_id, "prueba");
assert.equal(trial.ends_at, "2027-01-03T12:00:00.000Z");

// Notices: a week before, then once per month without paying.
const soon = resolveAccess(real, { ...paid, ends_at: "2026-12-08T00:00:00.000Z" }, today);
assert.deepEqual(planNotice(soon, today), {
  notice: "expires_soon",
  key: "expires_soon:2026-12-08T00:00:00.000Z",
});
assert.equal(
  planNotice(resolveAccess(real, { ...paid, ends_at: "2026-12-30T00:00:00.000Z" }, today), today),
  null,
);
const month2 = new Date("2027-01-05T00:00:00Z");
assert.equal(planNotice(resolveAccess(real, paid, month2), month2)?.notice, "hiding_half");
assert.equal(planNotice(resolveAccess(real, null, today), today), null);

// Received in hand by the administration (AG-253): cash needs no reference, a transfer does.
const inHand = { plan_id: "emprendedor", period: "monthly", request_id: "abcd-1234" };
const cash = parseRegisteredPayment(
  { ...inHand, currency: "usd", method: "cash" },
  real,
  500,
  today,
);
assert.deepEqual([cash.id, cash.method, cash.reference], ["ppay_abcd-1234", "cash", ""]);
for (const wrong of [
  { ...inHand, currency: "usd", method: "transfer" },
  { ...inHand, currency: "usd" },
  { ...inHand, currency: "usd", method: "cash", request_id: "" },
  { ...inHand, plan_id: "gratis", currency: "usd", method: "cash" },
])
  assert.throws(() => parseRegisteredPayment(wrong, real, 500, today));
assert.throws(() => parsePaymentReport({ ...inHand, currency: "usd" }, real, 500, today, "x"));

// Only a plan nobody has, and never the ones the system itself gives.
assert.equal(removePlan(real, "negocio", new Set(["emprendedor"])).length, real.length - 1);
assert.throws(() => removePlan(real, "negocio", new Set(["negocio"])));
for (const id of ["gratis", "prueba", "nada"]) assert.throws(() => removePlan(real, id, new Set()));

console.log("plans: ok");
