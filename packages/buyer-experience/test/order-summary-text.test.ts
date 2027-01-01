import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./format-price" ? "./format-price.ts" : specifier, context),
});
const { orderSummaryText } = await import("../src/lib/order-summary-text.ts");

const order = (display_id: number, status = "pending") => ({
  id: `order_${display_id}`,
  display_id,
  status,
  currency_code: "usd",
  total: 13,
  shipping_total: 3,
  seller: { id: "sel_1", name: "Bodega" },
  items: [{ id: "i", title: "Café", variant_title: "Default variant", quantity: 2, total: 10 }],
});
const group = (orders: ReturnType<typeof order>[]) => ({
  id: "og_1",
  display_id: 1,
  created_at: "2026-12-29T12:00:00.000Z",
  seller_count: orders.length,
  total: 99,
  orders,
});

test("says what was bought from each store and leaves cancelled orders out of the total", () => {
  const text = orderSummaryText(group([order(4), order(5, "canceled")])).replaceAll(" ", " ");
  assert.match(text, /^Compra en AgeStyles · 29 de diciembre de 2026/);
  assert.match(
    text,
    /Bodega · Pedido #4\n2 × Café · 10,00 USD\nEntrega: 3,00 USD\nTotal de la tienda: 13,00 USD/,
  );
  assert.match(text, /Pedido #5\n.*\nPedido cancelado/);
  assert.match(text, /\nTotal: 13,00 USD\n/);
  assert.match(text, /No es factura/);
});

test("a discount is told apart from what the product cost", () => {
  const discounted = {
    ...order(9),
    total: 10.5,
    items: [{ id: "i", title: "Galletas", quantity: 1, total: 7.5, original_total: 10 }],
  };
  assert.match(
    orderSummaryText(group([discounted])).replaceAll("\u00a0", " "),
    /1 × Galletas · 10,00 USD\nEntrega: 3,00 USD\nDescuento: -2,50 USD\nTotal de la tienda: 10,50 USD/,
  );
});

test("one store needs no second total", () => {
  assert.doesNotMatch(orderSummaryText(group([order(4)])), /\nTotal:/);
});
