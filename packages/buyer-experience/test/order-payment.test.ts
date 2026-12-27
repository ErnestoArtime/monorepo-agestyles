import assert from "node:assert/strict";
import { test } from "node:test";
import { submitOrderPayment } from "@agestyles/api-client/manual-payments";
import { preparePaymentProof } from "../src/lib/order-payment.ts";

const order = { total: 14.75, currency_code: "usd" };

test("cash without a photo submits the full amount and reference for review", async () => {
  const body = preparePaymentProof(order, null, "cash", "  Ana, hoy a las 10  ");
  assert.ok(!("error" in body));
  const result = await submitOrderPayment(
    {
      async fetch<T>(path: unknown, options?: { method?: string; body?: unknown }) {
        assert.equal(path, "/store/orders/order_demo/manual-payments");
        assert.equal(options?.method, "POST");
        assert.deepEqual(options?.body, {
          method: "cash",
          amount: "14.75",
          currency_code: "usd",
          reference: "Ana, hoy a las 10",
        });
        return {
          manual_payment: { id: "proof_demo", status: "pending", rejection_reason: null },
        } as T;
      },
    },
    "order_demo",
    body,
  );
  assert.equal(result.manual_payment.status, "pending");
});

test("cash can include a receipt and keeps the frozen CUP amount with or without a photo", () => {
  const settlement = {
    currency: "cup" as const,
    usd: order.total,
    rate: 400,
    amount: 5900,
    valid_until: "2026-12-28T10:00:00Z",
    locked_at: "2026-12-27T10:00:00Z",
  };
  const payment = {
    method: "cash",
    amount: "5900.00",
    currency_code: "cup",
    reference: "Ana, hoy",
  };
  assert.deepEqual(preparePaymentProof(order, settlement, "cash", "Ana, hoy"), payment);
  assert.deepEqual(preparePaymentProof(order, settlement, "cash", "Ana, hoy", "YWJj"), {
    ...payment,
    receipt_image_base64: "YWJj",
  });
});

test("cash requires a reference and the other methods still require an image", () => {
  assert.deepEqual(preparePaymentProof(order, null, "cash", "  ", "YWJj"), {
    error: "Escribe a quién pagaste y cuándo.",
  });
  for (const method of ["transfer", "deposit", "other"] as const) {
    assert.deepEqual(preparePaymentProof(order, null, method, "REF"), {
      error: "Adjunta una imagen del comprobante.",
    });
    assert.deepEqual(preparePaymentProof(order, null, method, "REF", "YWJj"), {
      method,
      reference: "REF",
      currency_code: "usd",
      amount: "14.75",
      receipt_image_base64: "YWJj",
    });
  }
});
