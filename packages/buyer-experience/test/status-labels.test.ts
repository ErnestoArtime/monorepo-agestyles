import assert from "node:assert/strict";
import test from "node:test";
import { getStatusLabel, lineStatusText, PAYMENT_STATUS_LABELS } from "../src/lib/status-labels.ts";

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

test("a product that is ready is not said to be still in preparation", () => {
  const line = { status: "ready", quantity: 1, ready_quantity: 1, shipped_quantity: 0 };
  assert.equal(lineStatusText(line, false), "Listo para enviar");
  assert.equal(lineStatusText(line, true), "Listo para recoger");
  assert.equal(
    lineStatusText({ ...line, status: "partially_prepared", quantity: 3 }, false),
    "En preparación · 1 de 3 listas",
  );
  assert.equal(
    lineStatusText(
      { ...line, status: "partially_shipped", quantity: 3, shipped_quantity: 2 },
      false,
    ),
    "Enviado en parte · 2 de 3 unidades",
  );
  assert.equal(
    lineStatusText({ ...line, status: "delivered", shipped_quantity: 1 }, true),
    "Recogido",
  );
});
