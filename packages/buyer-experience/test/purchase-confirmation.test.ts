import assert from "node:assert/strict";
import test from "node:test";
import { confirmedStoreCount, rememberPurchase } from "../src/lib/purchase-confirmation.ts";

test("only the most recent completed checkout can display a receipt", () => {
  assert.equal(confirmedStoreCount(undefined), undefined);
  assert.equal(confirmedStoreCount("unverified"), undefined);
  rememberPurchase("first", 2);
  assert.equal(confirmedStoreCount("first"), 2);
  assert.equal(confirmedStoreCount("other"), undefined);
  rememberPurchase("next", 1);
  assert.equal(confirmedStoreCount("first"), undefined);
  assert.equal(confirmedStoreCount("next"), 1);
});

test("incomplete results never default to a successful single-store order", () => {
  for (const count of [0, -1, NaN, 1.5]) {
    rememberPurchase("empty", count);
    assert.equal(confirmedStoreCount("empty"), undefined);
  }
  rememberPurchase(" ", 1);
  assert.equal(confirmedStoreCount(" "), undefined);
});

test("no muestra la compra en otra cuenta ni tras cerrar la sesión", () => {
  rememberPurchase("og_owner", 2, "cus_a");
  assert.equal(confirmedStoreCount("og_owner", "cus_a"), 2);
  assert.equal(confirmedStoreCount("og_owner", "cus_b"), undefined);
  assert.equal(confirmedStoreCount("og_owner"), undefined);
  rememberPurchase("og_guest", 1);
  assert.equal(confirmedStoreCount("og_guest"), 1);
  assert.equal(confirmedStoreCount("og_guest", "cus_b"), undefined);
});
