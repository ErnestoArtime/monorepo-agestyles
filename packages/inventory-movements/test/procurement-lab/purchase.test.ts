import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyReceiptQuantity,
  closePurchase,
  confirmPurchase,
  draftPurchase,
  receiptLine,
  saveSupplier,
} from "../../src/procurement.ts";
import { previewReceipt } from "./receipt.ts";

const scope = {
  seller_id: "A",
  managePurchases: true,
  viewCosts: true,
  editInventory: true,
  ownsLevel: (item: string, loc: string) => ["I", "J"].includes(item) && loc === "L",
};
const contact = { name: " Local ", reference: " prov-1 ", contact: "Mostrador" };
const supplier = saveSupplier(scope, "s", [], contact);
const line = { inventory_item_id: "I", location_id: "L", ordered: 2, unitMinor: "123" };
const input = {
  currency: "USD",
  lines: [line, { ...line, inventory_item_id: "J", ordered: 1, unitMinor: "200" }],
};
const draft = draftPurchase(scope, "o", supplier, input);
const order = confirmPurchase(scope, draft, supplier);

test("seller-scoped references, archived suppliers, immutable history", () => {
  assert.equal(supplier.reference, "PROV-1");
  assert.throws(
    () => saveSupplier(scope, "x", [supplier], { ...contact, reference: "PROV-1" }),
    /duplicate/,
  );
  const other = { ...scope, seller_id: "B" };
  assert.equal(saveSupplier(other, "x", [supplier], contact).seller_id, "B");
  assert.throws(() => saveSupplier(other, "s", [supplier], contact), /not found/);
  const archived = saveSupplier(scope, "s", [supplier], {
    ...contact,
    name: "Nuevo",
    archived: true,
  });
  assert.throws(() => confirmPurchase(scope, draft, archived), /cannot confirm/);
  assert.throws(() => draftPurchase(scope, "o", archived, input), /archived/);
  assert.equal(order.supplier.name, "Local");
  assert.equal(order.totalMinor, 446n);
  assert.deepEqual(order.received, [0, 0]);
});

test("reject injected fields, invalid money, duplicate levels and foreign inventory", () => {
  for (const change of [
    { seller_id: "B" },
    { unitMinor: 10 },
    { unitMinor: "1.2" },
    { unitMinor: "0" },
    { ordered: 0.5 },
    { ordered: 1000001 },
    { location_id: "X" },
  ]) {
    assert.throws(() =>
      draftPurchase(scope, "o", supplier, { ...input, lines: [{ ...line, ...change }] }),
    );
  }
  assert.throws(
    () => draftPurchase(scope, "o", supplier, { ...input, lines: [line, line] }),
    /duplicate/,
  );
  assert.throws(
    () => draftPurchase(scope, "o", supplier, { ...input, currency: "EUR" }),
    /currency/,
  );
  const large = draftPurchase(scope, "o", supplier, {
    currency: "CUP",
    lines: [{ ...line, unitMinor: "9007199254740993" }],
  });
  assert.equal(confirmPurchase(scope, large, supplier).totalMinor, 18014398509481986n);
});

test("check permissions and scope again on receipt and confirmation", () => {
  for (const change of [
    { managePurchases: false },
    { viewCosts: false },
    { editInventory: false },
    { seller_id: "B" },
    { ownsLevel: () => false },
  ]) {
    assert.throws(() => applyReceiptQuantity({ ...scope, ...change }, order, 0, 1));
  }
  assert.throws(
    () => confirmPurchase({ ...scope, ownsLevel: () => false }, draft, supplier),
    /not found/,
  );
  assert.throws(() => closePurchase({ ...scope, seller_id: "B" }, order), /not found/);
});

test("partial and complete order from AG-119, close only outstanding balance", () => {
  const stock = {
    seller_id: "A",
    inventory_item_id: "I",
    location_id: "L",
    currency: "USD",
    stocked: 0,
    reserved: 0,
    valueMinor: 0n,
  } as const;
  const receipt = previewReceipt("A", receiptLine(scope, order, 0), stock, {
    receipt_id: "r",
    quantity: 1,
  });
  assert.equal(receipt.kind, "apply");
  assert.equal(receipt.stock.valueMinor, 123n);
  const partial = applyReceiptQuantity(scope, order, 0, receipt.movement.delta);
  assert.equal(partial.status, "partial");
  assert.throws(() => applyReceiptQuantity(scope, partial, 0, 2), /quantity/);
  assert.equal(closePurchase(scope, order).status, "cancelled");
  const closed = closePurchase(scope, partial);
  assert.equal(closed.status, "closed");
  assert.deepEqual(closed.received, [1, 0]);
  assert.throws(() => receiptLine(scope, closed, 0), /closed/);
  const first = applyReceiptQuantity(scope, partial, 0, 1);
  assert.equal(first.status, "partial");
  assert.throws(() => receiptLine(scope, first, 0), /closed line/);
  const done = applyReceiptQuantity(scope, first, 1, 1);
  assert.equal(done.status, "received");
  assert.throws(() => closePurchase(scope, done), /closed/);
});
