import assert from "node:assert/strict";
import { test } from "node:test";

import { askBuyerChat, readBuyerChatAnswer } from "../src/lib/buyer-chat.ts";

test("envía solo la pregunta al mismo Store API", async () => {
  const signal = new AbortController().signal;
  const result = await askBuyerChat(
    async (path, init) => {
      assert.equal(path, "/store/agestyles/buyer-chat");
      assert.deepEqual(init, { method: "POST", body: { message: "¿Qué venden?" }, signal });
      return {
        answer: "  Puedes ver este producto.  ",
        products: [{ id: "prod_1", title: "Casa" }],
      };
    },
    " ¿Qué venden? ",
    signal,
  );
  assert.deepEqual(result, {
    answer: "Puedes ver este producto.",
    products: [{ id: "prod_1", title: "Casa" }],
    orders: [],
    requiresLogin: false,
  });
});

test("informa inicio de sesión y ignora fichas que no pueden navegar internamente", () => {
  const result = readBuyerChatAnswer({
    answer: "Entra a tu cuenta.",
    requiresLogin: true,
    products: [{ id: "https://ejemplo.test", title: "Fuera de la tienda" }],
    orders: [{ id: "order_1", label: "Pedido 1", status: "Enviado" }],
  });
  assert.equal(result.requiresLogin, true);
  assert.deepEqual(result.products, []);
  assert.deepEqual(result.orders, [{ id: "order_1", label: "Pedido 1", status: "Enviado" }]);
  assert.throws(() => readBuyerChatAnswer({ answer: "" }));
});

test("no consulta el servidor cuando la pregunta está vacía o supera el límite", async () => {
  const fetchChat = async () => {
    assert.fail("La solicitud no debe salir");
  };
  const signal = new AbortController().signal;
  for (const question of [" ", "a".repeat(601)]) {
    await assert.rejects(askBuyerChat(fetchChat, question, signal), /600 caracteres/);
  }
});
