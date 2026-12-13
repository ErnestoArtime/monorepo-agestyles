import assert from "node:assert/strict";
import test from "node:test";
import { getStatusLabel, PAYMENT_STATUS_LABELS } from "../src/lib/status-labels.ts";

test("los estados de pago del comprador se muestran en español", () => {
  for (const [state, label] of Object.entries({
    awaiting: "Pendiente de pago",
    not_paid: "Sin pagar",
    captured: "Pagado",
    partially_authorized: "Autorizado parcialmente",
    requires_action: "Requiere acción",
    canceled: "Cancelado",
    failed: "Pago fallido",
  }))
    assert.equal(getStatusLabel(state, PAYMENT_STATUS_LABELS), label);
  assert.equal(getStatusLabel("canceled"), "Cancelada");
});
