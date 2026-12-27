import assert from "node:assert/strict";
import {
  CouponError,
  checkCoupon,
  couponLabel,
  normalizeCouponCode,
  parseCouponInput,
  storedCouponCode,
} from "../src/coupons.ts";

/** Run with `node test/coupons.test.ts` (Node 24 strips the types). */

assert.equal(normalizeCouponCode(" bienvenida 10 "), "BIENVENIDA10");
assert.equal(normalizeCouponCode("Ñandú-5"), "NANDU-5");
assert.throws(() => normalizeCouponCode("ab"), CouponError);
assert.throws(() => normalizeCouponCode("con*simbolo"), CouponError);
assert.throws(() => normalizeCouponCode("A".repeat(21)), CouponError);

const ok = parseCouponInput({ code: "hola5", kind: "percent", value: "5" });
assert.deepEqual(ok, {
  code: "HOLA5",
  kind: "percent",
  value: 5,
  min_subtotal: null,
  starts_at: null,
  ends_at: null,
  max_uses: null,
  per_buyer: 1,
});
const full = parseCouponInput({
  code: "VERANO",
  kind: "fixed",
  value: "2,5",
  min_subtotal: "20",
  starts_at: "2026-12-01",
  ends_at: "2026-12-31",
  max_uses: 50,
  per_buyer: 2,
});
assert.equal(full.value, 2.5);
// A day is a whole day in La Habana (UTC−5 in winter, UTC−4 in summer), not a midnight in UTC.
assert.equal(full.starts_at, "2026-12-01T05:00:00.000Z");
assert.equal(full.ends_at, "2027-01-01T04:59:59.000Z");
assert.equal(
  parseCouponInput({ code: "JULIO", kind: "fixed", value: 1, ends_at: "2026-07-31" }).ends_at,
  "2026-08-01T03:59:59.000Z",
);
assert.equal(full.per_buyer, 2);
assert.equal(full.max_uses, 50);

assert.throws(() => parseCouponInput({ code: "ABC", kind: "x", value: 1 }), CouponError);
assert.throws(() => parseCouponInput({ code: "ABC", kind: "percent", value: 0 }), CouponError);
assert.throws(() => parseCouponInput({ code: "ABC", kind: "percent", value: 95 }), CouponError);
assert.throws(() => parseCouponInput({ code: "ABC", kind: "percent", value: 2.5 }), CouponError);
assert.throws(() => parseCouponInput({ code: "ABC", kind: "fixed", value: -1 }), CouponError);
assert.throws(
  () => parseCouponInput({ code: "ABC", kind: "fixed", value: 1, max_uses: 0 }),
  CouponError,
);
assert.throws(
  () => parseCouponInput({ code: "ABC", kind: "fixed", value: 1, per_buyer: 0 }),
  CouponError,
);
assert.throws(
  () =>
    parseCouponInput({
      code: "ABC",
      kind: "fixed",
      value: 1,
      starts_at: "2026-12-10",
      ends_at: "2026-12-01",
    }),
  CouponError,
);
assert.throws(
  () => parseCouponInput({ code: "ABC", kind: "fixed", value: 1, ends_at: "no es fecha" }),
  CouponError,
);

assert.equal(storedCouponCode("k3j9", "HOLA5"), "k3j9~HOLA5");

// checkCoupon: each rule, in the order the buyer would care about.
const coupon = {
  min_subtotal: 20,
  starts_at: "2026-12-01T00:00:00.000Z",
  ends_at: "2026-12-31T00:00:00.000Z",
  max_uses: 10,
  per_buyer: 1,
};
const base = { now: new Date("2026-12-15T12:00:00Z"), subtotal: 30, total_uses: 0, buyer_uses: 0 };
assert.deepEqual(checkCoupon(coupon, base), { ok: true });
assert.equal(
  (checkCoupon(coupon, { ...base, now: new Date("2026-11-30T00:00:00Z") }) as any).reason,
  "not_started",
);
assert.equal(
  (checkCoupon(coupon, { ...base, now: new Date("2027-01-01T00:00:00Z") }) as any).reason,
  "expired",
);
assert.equal((checkCoupon(coupon, { ...base, total_uses: 10 }) as any).reason, "exhausted");
assert.equal((checkCoupon(coupon, { ...base, buyer_uses: 1 }) as any).reason, "buyer_limit");
assert.equal((checkCoupon(coupon, { ...base, subtotal: 19.99 }) as any).reason, "min_subtotal");
// A store that allows two uses per buyer.
assert.deepEqual(checkCoupon({ ...coupon, per_buyer: 2 }, { ...base, buyer_uses: 1 }), {
  ok: true,
});
// No limits at all.
assert.deepEqual(
  checkCoupon(
    { min_subtotal: null, starts_at: null, ends_at: null, max_uses: null, per_buyer: 1 },
    { ...base, total_uses: 9999 },
  ),
  { ok: true },
);

assert.equal(couponLabel({ kind: "percent", value: 5 }), "5 % de descuento");
assert.equal(couponLabel({ kind: "fixed", value: 2.5 }), "2,5 USD de descuento");

console.log("coupons: ok");
