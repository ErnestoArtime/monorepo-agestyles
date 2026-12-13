import assert from "node:assert/strict";
import { test } from "node:test";
import { previewMargin, previewReceipt } from "./receipt.ts";

const scope = {
  seller_id: "A",
  inventory_item_id: "I",
  location_id: "L",
  currency: "USD",
} as const;
const line = {
  ...scope,
  supplier: { seller_id: "A", id: "S" },
  order_id: "O",
  line_id: "P",
  status: "confirmed",
  ordered: 3,
  received: 0,
  unitMinor: 125n,
} as const;
const stock = { ...scope, stocked: 2, reserved: 1, valueMinor: 100n };
const cmd = { receipt_id: "R", quantity: 2 };
const receive = () => {
  const first = previewReceipt("A", line, stock, cmd);
  assert.equal(first.kind, "apply");
  return first;
};

test("two partial receipts, reservations unchanged, original snapshot untouched", () => {
  const first = receive();
  assert.equal(first.line.status, "partial");
  assert.deepEqual(first.stock, { ...stock, stocked: 4, valueMinor: 350n });
  assert.equal(first.movement.type, "alta");
  assert.equal(first.movement.delta, 2);
  const last = previewReceipt("A", first.line, first.stock, { receipt_id: "R2", quantity: 1 });
  assert.equal(last.kind, "apply");
  assert.equal(last.line.status, "received");
  assert.equal(last.stock.valueMinor, 475n);
  assert.equal(stock.stocked, 2);
  assert.equal(line.received, 0);
  assert.deepEqual(previewReceipt("A", last.line, last.stock, cmd, first.record), {
    kind: "replay",
    result: { received: 2, after: 4 },
  });
  assert.throws(() => previewReceipt("A", last.line, last.stock, cmd), /closed/);
});

test("idempotency rejects different quantity, cost and line", () => {
  const { record } = receive();
  assert.throws(
    () => previewReceipt("A", line, stock, { ...cmd, quantity: 1 }, record),
    /conflict/,
  );
  for (const change of [{ unitMinor: 124n }, { line_id: "Q" }]) {
    assert.throws(
      () => previewReceipt("A", { ...line, ...change }, stock, cmd, record),
      /conflict/,
    );
  }
});

test("seller, supplier, location, stock item and currency isolation", () => {
  assert.throws(() => previewReceipt("B", line, stock, cmd, receive().record), /seller/);
  const supplier = { ...line.supplier, seller_id: "B" };
  assert.throws(() => previewReceipt("A", { ...line, supplier }, stock, cmd), /seller/);
  for (const change of [
    { seller_id: "B" },
    { location_id: "L2" },
    { inventory_item_id: "I2" },
    { currency: "CUP" as const },
  ]) {
    assert.throws(() => previewReceipt("A", line, { ...stock, ...change }, cmd), /mismatch/);
  }
});

test("no cancelled or excess receipts, fractional or unsafe units", () => {
  assert.throws(() => previewReceipt("A", { ...line, status: "cancelled" }, stock, cmd), /closed/);
  for (const quantity of [-1, 0, 0.5, 4, NaN, 2 ** 53]) {
    assert.throws(
      () => previewReceipt("A", line, stock, { ...cmd, quantity }),
      /quantity|overdelivery/,
    );
  }
});

test("missing cost, inconsistent stock and orphan value fail closed", () => {
  for (const change of [
    { valueMinor: null },
    { reserved: 3 },
    { stocked: 0, reserved: 0 },
    { valueMinor: -1n },
  ]) {
    assert.throws(
      () => previewReceipt("A", line, { ...stock, ...change }, cmd),
      /valuation|stock|value|amount/,
    );
  }
});

test("CUP stays separate; large monetary amounts remain exact", () => {
  const unitMinor = 2n ** 60n + 1n;
  const cup = { ...stock, currency: "CUP" as const };
  const entry = previewReceipt("A", { ...line, currency: "CUP", unitMinor }, cup, cmd);
  assert.equal(entry.kind, "apply");
  assert.equal(entry.stock.valueMinor, 100n + 2n * unitMinor);
  assert.throws(() => previewMargin(cup, 1, "USD", 20n), /currency/);
});

test("gross loss allowed; rounding never loses value across successive sales", () => {
  assert.deepEqual(previewMargin(receive().stock, 1, "USD", 80n), {
    costMinor: 88n,
    grossMinor: -8n,
    residualMinor: 262n,
  });
  for (let count = 1; count <= 20; count++) {
    for (let amount = 0n; amount < 50n; amount++) {
      let total = 0n;
      for (let stocked = count; stocked > 0; stocked--) {
        total += previewMargin(
          { ...stock, stocked, reserved: 0, valueMinor: amount - total },
          1,
          "USD",
          100n,
        ).costMinor;
      }
      assert.equal(total, amount);
    }
  }
});
