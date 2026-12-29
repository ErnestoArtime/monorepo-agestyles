import assert from "node:assert/strict";
import { test } from "node:test";
import { changeSummary } from "../src/lib/product-change-summary.ts";
import { orderIds, orderPaymentStates } from "../src/lib/order-payment-states.ts";

test("the administration reads what a request changes, in the words of the product sheet", () => {
  const lines = changeSummary(
    [
      {
        action: "UPDATE",
        details: { field: "title", value: "Vestido corto", previous_value: "Vestido" },
      },
      {
        action: "UPDATE",
        details: {
          field: "images",
          value: [{ url: "https://m/2.webp" }, { url: "javascript:alert(1)" }],
          previous_value: [],
        },
      },
      {
        action: "VARIANT_UPDATE",
        details: { variant_id: "v1", fields: { sku: "B" }, previous_fields: { sku: null } },
      },
      { action: "VARIANT_REMOVE", details: { variant_id: "v1" } },
      { action: "VARIANT_ADD", details: { variant: { title: "XL" } } },
      { action: "FUTURE", details: null },
    ],
    new Map([["v1", "M"]]),
  );
  assert.deepEqual(lines, [
    { label: "Nombre", before: "Vestido", after: "Vestido corto" },
    { label: "Fotos", photos_before: [], photos_after: ["https://m/2.webp"] },
    { label: "SKU de «M»", before: null, after: "B" },
    { label: "Se retira la variante", before: "M" },
    { label: "Variante nueva", after: "XL" },
    { label: "Otro cambio", after: "FUTURE" },
  ]);
});

test("a verified proof wins over a later rejected one, and only valid orders are asked for", async () => {
  assert.deepEqual(orderIds("order_a1,og_1,order_b2"), ["order_a1", "order_b2"]);
  const service = {
    listManualPayments: async () => [
      { order_id: "order_a1", status: "verified" },
      { order_id: "order_a1", status: "rejected" },
      { order_id: "order_b2", status: "pending" },
    ],
  };
  const states = await orderPaymentStates(service, ["order_a1", "order_b2"]);
  assert.deepEqual(
    states.map(({ order_id, status }) => ({ order_id, status })),
    [
      { order_id: "order_a1", status: "verified" },
      { order_id: "order_b2", status: "pending" },
    ],
  );
});
