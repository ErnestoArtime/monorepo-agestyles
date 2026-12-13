import { test } from "node:test";
import assert from "node:assert/strict";
import { purchaseOwner } from "../src/lib/purchase-owner.ts";

const membership = { seller_id: "s1", member_id: "m1", is_owner: true };
function request(row = membership, type = "member") {
  return {
    auth_context: { actor_type: type, actor_id: "m1" },
    seller_context: { seller_id: "s1" },
    scope: {
      resolve(key) {
        assert.equal(key, "seller");
        return {
          async listSellerMembers(filters) {
            assert.deepEqual(filters, { member_id: "m1", seller_id: "s1" });
            return [row];
          },
        };
      },
    },
  };
}
test("procurement requires explicit activation, a member session and ownership of the selected store", async () => {
  for (const setting of [undefined, "", "*", "s10,s2"])
    assert.equal(await purchaseOwner(request(), setting), null);
  assert.equal(await purchaseOwner(request(membership, "customer"), "s1"), null);
  for (const change of [{ seller_id: "s2" }, { member_id: "m2" }, { is_owner: false }]) {
    assert.equal(await purchaseOwner(request({ ...membership, ...change }), "s1"), null);
  }
  assert.deepEqual(await purchaseOwner(request(), "s2, s1"), { seller: "s1", actor: "m1" });
});
