import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmedOrderNumbers,
  confirmedStoreCount,
  confirmedSummary,
  rememberPurchase,
  restorePurchase,
} from "../src/lib/purchase-confirmation.ts";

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

test("each store's order keeps the number its team sees", () => {
  const orders = [
    { display_id: 12, seller: { id: "sel_a" } },
    { display_id: 13, seller: { id: "sel_b" } },
    { display_id: null, seller: { id: "sel_c" } },
  ];
  rememberPurchase("og_numbers", 3, null, orders);
  assert.deepEqual(confirmedOrderNumbers("og_numbers"), { sel_a: 12, sel_b: 13 });
  assert.deepEqual(confirmedOrderNumbers("og_other"), {});
  assert.deepEqual(confirmedOrderNumbers("og_numbers", "cus_a"), {});
});

test("a guest who reloads gets back the purchase this device kept", () => {
  const store = { name: "Bodega", whatsapp: null };
  const kept = {
    groupId: "og_kept",
    at: "2027-01-01T12:00:00Z",
    email: "ana@example.test",
    total: 17,
    currency: "usd",
    stores: [
      { ...store, id: "sel_a", number: 10, pickup: false },
      { ...store, id: "sel_b", number: 9, pickup: true },
    ],
  };
  restorePurchase(kept);
  assert.equal(confirmedStoreCount("og_kept"), 2);
  assert.equal(confirmedStoreCount("og_kept", "cus_a"), undefined);
  assert.deepEqual(confirmedOrderNumbers("og_kept"), { sel_a: 10, sel_b: 9 });
  assert.deepEqual(confirmedSummary("og_kept"), {
    total: 17,
    currency: "usd",
    email: "ana@example.test",
    pickups: ["sel_b"],
    pickup: false,
  });
  restorePurchase({ ...kept, total: null, currency: null });
  assert.equal(confirmedSummary("og_kept"), undefined);
});
