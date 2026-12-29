import assert from "node:assert/strict";
import test from "node:test";
import { parseCouponInput } from "../../../packages/domain/src/coupons.ts";
import { editedCoupon, offersInScope, parseCouponScope } from "../src/lib/coupon-scope-rules.ts";

const offer = (id, product_id, mpath) => ({
  id,
  product_id,
  product: { categories: mpath ? [{ id: mpath.split(".").at(-1), mpath }] : [] },
});
const offers = [
  offer("o1", "p1", "pcat_ropa.pcat_camisas"),
  offer("o2", "p2", "pcat_ropa"),
  offer("o3", "p3", null),
];

test("a coupon reaches everything, some products or a category with the ones inside it", () => {
  assert.deepEqual(offersInScope(offers, {}), ["o1", "o2", "o3"]);
  assert.deepEqual(offersInScope(offers, { product_ids: ["p3"] }), ["o3"]);
  assert.deepEqual(offersInScope(offers, { category_ids: ["pcat_ropa"] }), ["o1", "o2"]);
  assert.deepEqual(offersInScope(offers, { category_ids: ["pcat_camisas"] }), ["o1"]);
  assert.deepEqual(offersInScope(offers, { category_ids: ["pcat_otra"] }), []);
});

test("the scope is checked, and an empty list means everything", () => {
  assert.deepEqual(parseCouponScope({ product_ids: ["p1", "p1"], category_ids: [] }), {
    product_ids: ["p1"],
  });
  assert.throws(() => parseCouponScope({ product_ids: "p1" }), /productos del cupón/);
  assert.throws(() => parseCouponScope({ category_ids: [{}] }), /productos del cupón/);
});

test("an edit keeps what is not sent, and never the code or the kind", () => {
  const record = parseCouponInput({
    code: "HOLA5",
    kind: "percent",
    value: 5,
    ends_at: "2027-01-10",
  });
  const edited = parseCouponInput(editedCoupon(record, { value: "10", kind: "fixed", code: "X" }));
  assert.deepEqual(edited, { ...record, value: 10 });
  assert.equal(parseCouponInput(editedCoupon(record, { ends_at: "" })).ends_at, null);
});
