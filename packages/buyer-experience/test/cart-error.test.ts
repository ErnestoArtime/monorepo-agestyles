import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addErrorMessage,
  orderErrorMessage,
  quantityErrorMessage,
  unitsLeft,
} from "../src/lib/cart-error.ts";

const http = (status: number, message: string) => Object.assign(new Error(message), { status });

test("pedir más unidades de las que hay se explica, no se invita a repetirlo", () => {
  // Exact answer of production when adding 2 units of an offer that has 1 (22 dic 2026).
  const error = http(400, "Some inventory item linked to an offer does not have sufficient stock");
  assert.match(addErrorMessage(error, 2), /cantidad menor/);
  assert.match(addErrorMessage(error, 1), /No quedan más unidades/);
  assert.equal(
    quantityErrorMessage(error),
    "No hay más unidades disponibles. Tu carrito sigue igual.",
  );
  assert.match(orderErrorMessage(error), /unidades.*Revisa las cantidades/);
  for (const text of [addErrorMessage(error, 2), orderErrorMessage(error)])
    assert.doesNotMatch(text, /Inténtalo de nuevo/i);
});

test("reconoce también el aviso al aumentar la cantidad en el carrito", () => {
  const error = http(
    400,
    "Cannot increase quantity: an inventory item linked to the offer is out of stock",
  );
  assert.match(quantityErrorMessage(error), /No hay más unidades/);
  assert.match(addErrorMessage({ code: "insufficient_inventory" }, 1), /No quedan más unidades/);
});

test("otros fallos no se atribuyen a la falta de unidades", () => {
  for (const error of [
    null,
    new Error("Network request failed"),
    http(400, "Invalid quantity"),
    http(500, "out of stock"),
  ]) {
    for (const text of [
      addErrorMessage(error, 2),
      quantityErrorMessage(error),
      orderErrorMessage(error),
    ])
      assert.doesNotMatch(text, /unidades/);
  }
  assert.match(orderErrorMessage(new TypeError("Failed to fetch")), /conexión/);
});

test("limita la cantidad a lo que queda, contando lo que ya está en el carrito", () => {
  assert.deepEqual(unitsLeft(1), { max: 1, note: "Solo queda 1 unidad." });
  assert.deepEqual(unitsLeft(25), { max: 25, note: null });
  assert.deepEqual(unitsLeft(5, 2), { max: 3, note: "Solo quedan 3 unidades más." });
  assert.deepEqual(unitsLeft(1, 1), {
    max: 0,
    note: "Ya tienes en el carrito la única unidad disponible.",
  });
  assert.match(unitsLeft(3, 4).note ?? "", /todas las unidades/);
  assert.deepEqual(unitsLeft(null, 2), { max: undefined, note: null });
});
