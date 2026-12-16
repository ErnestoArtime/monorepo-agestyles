import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryPinDecision, isCurrentDeliveryDraft } from "../src/lib/delivery-pin.ts";

test("a pin cannot be sent for pricing before its municipality is verified and agreed", () => {
  assert.equal(deliveryPinDecision(undefined, "Playa"), "unverified");
  assert.equal(deliveryPinDecision("Plaza de la Revolución", "Playa"), "mismatch");
  assert.equal(deliveryPinDecision("Plaza de la Revolución", "Plaza de la Revolución"), "accept");
  assert.equal(deliveryPinDecision("Playa", undefined), "accept");
});

test("a late lookup cannot attach coordinates to a changed delivery draft", () => {
  const current = { address: "Calle ficticia #12, apto. A", city: "Playa" };
  assert.ok(isCurrentDeliveryDraft(current, { ...current }));
  assert.ok(!isCurrentDeliveryDraft(current, { ...current, city: "Plaza de la Revolución" }));
  assert.ok(!isCurrentDeliveryDraft(current, { ...current, address: "Calle ficticia #20" }));
});
