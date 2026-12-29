import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agreedCup,
  amountDue,
  buyerName,
  cancellation,
  canReduce,
  courierText,
  currentStage,
  deliveryNote,
  itemsLine,
  orderMapUrl,
  orderSummaryText,
} from "../lib/order-details.ts";

const money = (amount, currency = "usd") => `${amount} ${currency.toUpperCase()}`;
const order = {
  id: "order_1",
  display_id: 23,
  status: "pending",
  payment_status: "authorized",
  currency_code: "usd",
  total: 83,
  shipping_total: 3,
  items: [
    { id: "a", title: "Guayabera", variant_title: "L", quantity: 2, total: 60 },
    { id: "b", title: "Gorra", variant_title: "Default", quantity: 1, total: 20 },
    { id: "c", title: "Cinto", quantity: 1, total: 0 },
  ],
  shipping_address: { first_name: "Yane", phone: "53334444", address_1: "Calle 1", city: "Playa" },
  metadata: {
    delivery_note: " Timbre roto ",
    agestyles_settlement: { currency: "cup", amount: 80510, rate: 970, valid_until: "2026-12-30" },
  },
};

test("the pesos agreed are what has to be received, never the total in dollars", () => {
  assert.deepEqual(agreedCup(order), { amount: 80510, rate: 970, until: "2026-12-30" });
  assert.deepEqual(amountDue(order), { amount: 80510, currency: "cup" });
  assert.deepEqual(amountDue({ ...order, metadata: null }), { amount: 83, currency: "usd" });
  assert.equal(agreedCup({ ...order, metadata: { agestyles_settlement: "" } }), null);
});

test("an order is recognised by its buyer and its articles", () => {
  assert.equal(buyerName(order), "Yane");
  assert.equal(buyerName({ id: "x", buyer_name: "Leo" }), "Leo");
  assert.equal(itemsLine(order), "2 × Guayabera L · 1 × Gorra y 1 más");
  assert.equal(itemsLine({ id: "x", items: [{ id: "a", quantity: 1 }] }), null);
});

test("the map opens the marked point, or the address; a pickup has none", () => {
  const marked = {
    ...order,
    shipping_address: {
      ...order.shipping_address,
      metadata: { location: { lat: 23.1, lng: -82.4 } },
    },
  };
  assert.deepEqual(orderMapUrl(marked), {
    url: "https://www.google.com/maps/search/?api=1&query=23.1%2C-82.4",
    marked: true,
  });
  assert.equal(orderMapUrl(order).marked, false);
  assert.equal(
    orderMapUrl({ ...marked, shipping_methods: [{ name: "Recogida en tienda" }] }),
    null,
  );
});

test("the courier gets the address and what to collect; the buyer, the articles and the total", () => {
  const courier = courierText(order, money);
  assert.match(courier, /Teléfono: 53334444\nCalle 1, Playa\nNota: Timbre roto/);
  assert.match(courier, /Cobrar: 80510 CUP$/);
  assert.match(courierText({ ...order, proof: "verified" }, money), /No hay nada que cobrar$/);
  const summary = orderSummaryText(order, "Moda", money);
  assert.match(summary, /^Pedido #23 · Moda\n/);
  assert.match(summary, /Total: 83 USD\nA pagar en CUP: 80510 CUP\nPago: Por cobrar/);
  assert.doesNotMatch(summary, /53334444/);
});

test("notes, reasons, stages and what can still change", () => {
  assert.equal(deliveryNote(order), "Timbre roto");
  const canceled = {
    ...order,
    status: "canceled",
    metadata: { agestyles_cancellation: { reason: "Falta talla", by: "store" } },
  };
  assert.deepEqual(cancellation(canceled), {
    title: "Lo canceló la tienda",
    reason: "Falta talla",
  });
  assert.equal(cancellation(order), null);
  const at = "2026-12-29";
  const sent = { ...order, fulfillments: [{ id: "f", packed_at: at, shipped_at: at }] };
  assert.deepEqual(currentStage(sent), { id: "f", from: "dispatched" });
  assert.equal(currentStage(order), null);
  assert.equal(currentStage({ ...sent, status: "canceled" }), null);
  assert.equal(canReduce(order), true);
  assert.equal(canReduce(sent), false);
  assert.equal(canReduce({ ...order, proof: "pending" }), false);
  assert.equal(canReduce({ ...order, discount_total: 5 }), false);
});
