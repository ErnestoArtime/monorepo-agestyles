import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cancelObstacle,
  canCancelOrder,
  deliveryLines,
  orderDeliveryStatus,
  orderPaymentStatus,
} from "../lib/order-details.ts";

const delivered = "2026-11-23T16:00:00Z";
const order = {
  id: "order_demo",
  status: "pending",
  payment_status: "authorized",
  items: [
    { id: "one", quantity: 3 },
    { id: "two", quantity: 1 },
    { id: "digital", quantity: 1, requires_shipping: false },
  ],
};
const shipment = (id, line_item_id, quantity, timestamps = {}) => ({
  id,
  ...timestamps,
  items: [{ line_item_id, quantity }],
});

test("a delivery covering only part of a line stays partial even if the API says delivered", () => {
  const partial = {
    ...order,
    fulfillment_status: "delivered",
    fulfillments: [shipment("first", "one", 2, { delivered_at: delivered })],
  };
  assert.equal(orderDeliveryStatus(partial).stage, "partial");
  assert.deepEqual(
    deliveryLines(partial).map(({ covered, remaining }) => [covered, remaining]),
    [
      [2, 1],
      [0, 1],
    ],
  );
  assert.equal(orderPaymentStatus(partial.payment_status).label, "Por cobrar");
  assert.equal(partial.status, "pending");
});

test("multiple delivered shipments can finish all physical lines", () => {
  const complete = {
    ...order,
    fulfillments: [
      shipment("first", "one", 2, { delivered_at: delivered }),
      shipment("second", "one", 1, { delivered_at: delivered }),
      shipment("third", "two", 1, { delivered_at: delivered }),
    ],
  };
  assert.equal(orderDeliveryStatus(complete).stage, "delivered");
});

test("canceled shipments do not count and dispatch does not imply delivery", () => {
  const stillShipping = {
    ...order,
    fulfillments: [
      shipment("canceled", "one", 3, { delivered_at: delivered, canceled_at: delivered }),
      shipment("dispatched", "two", 1, { shipped_at: delivered }),
    ],
  };
  assert.equal(orderDeliveryStatus(stillShipping).stage, "dispatched");
  assert.deepEqual(
    deliveryLines(stillShipping, false).map(({ remaining }) => remaining),
    [3, 0],
  );
  assert.deepEqual(
    deliveryLines(stillShipping).map(({ remaining }) => remaining),
    [3, 1],
  );
});

test("a canceled order stays canceled despite recorded deliveries", () => {
  const canceled = {
    ...order,
    status: "canceled",
    fulfillments: [shipment("first", "one", 2, { delivered_at: delivered })],
  };
  assert.equal(orderDeliveryStatus(canceled).label, "Cancelada");
});

test("a delivered shipment without quantities cannot confirm the complete order", () => {
  const missingLines = {
    ...order,
    fulfillment_status: "delivered",
    fulfillments: [{ id: "unknown", delivered_at: delivered }],
  };
  assert.equal(orderDeliveryStatus(missingLines).label, "Entrega sin conciliar");
});

test("the reviewed proof says whether an accepted order was paid", () => {
  assert.equal(orderPaymentStatus("authorized", "pending").label, "Comprobante en revisión");
  assert.equal(orderPaymentStatus("authorized", "verified").label, "Cobrado");
  assert.equal(orderPaymentStatus("refunded", "verified").label, "Reembolsado");
});

test("only unpaid orders without dispatch or open proofs offer cancellation", () => {
  const pending = { ...order, fulfillment_status: "not_fulfilled" };
  assert(canCancelOrder(pending));
  assert(
    canCancelOrder({
      ...pending,
      fulfillment_status: "fulfilled",
      fulfillments: [shipment("first", "one", 1)],
    }),
  );
  assert(canCancelOrder({ ...pending, proof: "rejected" }));
  for (const change of [
    { status: "canceled" },
    { status: "completed" },
    { proof: "pending" },
    { proof: "verified" },
    { proofUnavailable: true },
    { payment_status: "captured" },
    { payment_status: "partially_captured" },
    { payment_status: undefined },
    { fulfillment_status: "partially_shipped" },
    { fulfillments: [shipment("first", "one", 1, { shipped_at: delivered })] },
    { fulfillments: [shipment("first", "one", 1, { delivered_at: delivered })] },
  ])
    assert.equal(canCancelOrder({ ...pending, ...change }), false);
  assert.equal(orderPaymentStatus("authorized", undefined, "canceled").label, "Cancelado");
  assert.equal(orderPaymentStatus("refunded", undefined, "canceled").label, "Reembolsado");
});

test("an order that left asks to go back a stage before canceling, as the server does (AG-304)", () => {
  const fulfilled = (timestamps) => ({
    ...order,
    fulfillment_status: "fulfilled",
    fulfillments: [shipment("first", "one", 3, timestamps)],
  });
  const ready = fulfilled({ packed_at: delivered });
  const sent = fulfilled({ packed_at: delivered, shipped_at: delivered });
  assert.deepEqual([canCancelOrder(ready), cancelObstacle(ready)], [true, null]);
  assert.deepEqual([canCancelOrder(sent), cancelObstacle(sent)], [false, "sent"]);
  assert.equal(cancelObstacle({ ...sent, proof: "verified" }), "paid");
  assert.equal(cancelObstacle({ ...sent, proof: "pending" }), "proof");
  assert.equal(cancelObstacle(fulfilled({ shipped_at: delivered, delivered_at: delivered })), null);
  assert.equal(cancelObstacle({ ...sent, status: "canceled" }), null);
  const till = { ...order, metadata: { pos_payment_method: "cash" } };
  assert.equal(canCancelOrder({ ...till, fulfillment_status: "not_fulfilled" }), false);
});

test("going back a stage leaves the order to be prepared, not canceled", () => {
  const back = {
    ...order,
    fulfillment_status: "canceled",
    fulfillments: [shipment("undone", "one", 3, { canceled_at: delivered })],
  };
  assert.equal(orderDeliveryStatus(back).stage, "pending");
  assert.equal(orderDeliveryStatus({ ...back, status: "canceled" }).label, "Cancelada");
});
