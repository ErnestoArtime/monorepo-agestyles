import assert from "node:assert/strict";
import { test } from "node:test";
import { apiMessage, errorCause, explainError, isStockError } from "../src/error-cause.ts";

const http = (status: number, message = "x") => Object.assign(new Error(message), { status });

test("reconoce la falta de unidades con cada texto que devuelve el servidor", () => {
  for (const message of [
    "Some inventory item linked to an offer does not have sufficient stock",
    "Cannot increase quantity: an inventory item linked to the offer is out of stock",
    "Some variant does not have the required inventory",
    "Not enough stock available for item iitem_1 at location sloc_1",
    "Insufficient inventory",
  ])
    assert.ok(isStockError(http(400, message)), message);
  assert.ok(isStockError({ code: "insufficient_inventory" }));
  assert.equal(isStockError(http(500, "out of stock")), false);
  assert.equal(isStockError(http(400, "Invalid quantity")), false);
});

test("distingue conexión, sesión, exceso de intentos y servicio caído", () => {
  assert.equal(errorCause(new TypeError("Network request failed")), "offline");
  assert.equal(errorCause(http(401)), "session");
  assert.equal(errorCause(http(429)), "busy");
  assert.equal(errorCause(http(502)), "unavailable");
  assert.equal(errorCause(http(400)), "refused");
  assert.equal(errorCause(null), null);
});

test("conserva qué falló y cambia solo el consejo que no ayuda", () => {
  const fallback = "No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.";
  const offline = explainError(new TypeError("Failed to fetch"), fallback);
  assert.match(offline, /^No se pudo iniciar sesión\. Comprueba tu conexión/);
  assert.doesNotMatch(offline, /datos/);
  assert.match(explainError(http(429), fallback), /Espera un minuto/);
  assert.match(explainError(http(503), fallback), /en unos minutos/);
  assert.equal(explainError(http(400), fallback), fallback);
});

test("muestra las validaciones en español y nunca el texto en inglés", () => {
  for (const message of [
    "Este pedido está cancelado.",
    "Tu plan permite 3 cupones.",
    "Ya usaste ese código",
  ])
    assert.equal(apiMessage(http(400, message)), message);
  for (const message of [
    "Cannot increase quantity",
    "Order order_1 already has a pending or verified payment proof.",
    "currency must be usd or cup.",
    "Invalid request: Field 'a' is required",
    "",
  ])
    assert.equal(apiMessage(http(400, message)), null, message);
  assert.equal(apiMessage(http(500, "Este pedido está cancelado.")), null);
});
