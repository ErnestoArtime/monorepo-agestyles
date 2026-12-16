import { test } from "node:test";
import assert from "node:assert/strict";
import { addErrorMessage, quantityErrorMessage } from "../src/lib/cart-error.ts";

test("explains the production inventory error after the SDK strips the code", () => {
  const err = Object.assign(
    new Error("Cannot increase quantity: an inventory item linked to the offer is out of stock"),
    { status: 400 },
  );
  assert.equal(
    quantityErrorMessage(err),
    "No hay más unidades disponibles. Tu carrito sigue igual.",
  );
  assert.match(addErrorMessage(err, 2), /cantidad menor/);
});

test("handles the inventory code independently of language", () => {
  assert.match(addErrorMessage({ code: "insufficient_inventory" }, 1), /No quedan más unidades/);
});

test("network, server and validation errors do not claim inventory is exhausted", () => {
  for (const error of [
    null,
    new Error("Network request failed"),
    { status: 400, message: "Invalid quantity" },
    { status: 500, message: "out of stock" },
  ]) {
    assert.match(quantityErrorMessage(error), /Inténtalo de nuevo/);
    assert.match(addErrorMessage(error, 1), /Inténtalo de nuevo/);
  }
});
