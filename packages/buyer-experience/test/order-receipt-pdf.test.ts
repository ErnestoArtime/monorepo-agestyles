import assert from "node:assert/strict";
import { test } from "node:test";
import { activeTotal, type BuyerOrderGroupDetail } from "@agestyles/api-client/buyer-orders";
import { createOrderReceiptPdf } from "../src/lib/order-receipt-pdf.ts";

const group: BuyerOrderGroupDetail = {
  id: "og_demo",
  display_id: 725,
  created_at: "2026-12-16T18:00:00Z",
  seller_count: 2,
  total: 26,
  orders: [
    {
      id: "order_demo1",
      display_id: 17,
      currency_code: "usd",
      status: "pending",
      payment_status: "not_paid",
      total: 10,
      seller: { id: "sel_a", name: "Tienda Río" },
      items: [{ id: "item_1", title: "Café (molido) \\ intenso", quantity: 2, total: 10 }],
    },
    {
      id: "order_demo2",
      display_id: 18,
      currency_code: "usd",
      status: "pending",
      total: 16,
      seller: { id: "sel_b", name: "La Segunda" },
      items: [{ id: "item_2", title: "Miel natural", quantity: 1, total: 16 }],
    },
  ],
};
test("shop receipt contains two real sellers and clear non-payment label", () => {
  const pdf = createOrderReceiptPdf(
    {
      ...group,
      email: "customer@example.test",
      shipping_address: { phone: "000999888", address_1: "private" },
    } as BuyerOrderGroupDetail,
    group.id,
  );
  assert.match(pdf, /%PDF-1\.4/);
  assert.ok(pdf.includes("Tienda R\\355o"));
  assert.ok(pdf.includes("Caf\\351 \\(molido\\) \\\\ intenso"));
  assert.match(pdf, /La Segunda/);
  assert.match(pdf, /Total del pedido: 26,00 USD/);
  assert.match(pdf, /No es factura ni comprobante de pago/);
  assert.doesNotMatch(pdf, /example\.test|000999888|private|not_paid/);
  assert.throws(() => createOrderReceiptPdf(group, "og_different"), /no disponible/);
});
test("the summary and receipt use the stores' current totals after a return", () => {
  const [first, second] = group.orders;
  const partial = {
    ...group,
    orders: [{ ...first, total: 5, items: [{ ...first.items[0], total: 5 }] }, second],
  };
  assert.equal(activeTotal(partial), 21);
  const pdf = createOrderReceiptPdf(partial, group.id);
  assert.match(pdf, /Total de la tienda: 5,00 USD/);
  assert.match(pdf, /Total del pedido: 21,00 USD/);
  assert.doesNotMatch(pdf, /Total del pedido: 26,00 USD/);

  const returned = {
    ...group,
    orders: [
      { ...first, total: 0, items: [{ ...first.items[0], total: 0 }] },
      { ...second, status: "canceled" },
    ],
  };
  assert.equal(activeTotal(returned), 0);
  const zero = createOrderReceiptPdf(returned, group.id);
  assert.match(zero, /Pedido cancelado/);
  assert.match(zero, /Total del pedido: 0,00 USD/);
  assert.doesNotMatch(zero, /Total de la tienda: 16,00 USD/);
});

test("the receipt adds up: delivery and discount have their own line, with the known numbers", () => {
  const [first, second] = group.orders;
  const pdf = createOrderReceiptPdf(
    {
      ...group,
      orders: [
        {
          ...first,
          total: 0,
          items: [{ id: "i", title: "Galletas", quantity: 1, total: 0, original_total: 2.5 }],
        },
        { ...second, total: 21, shipping_total: 5 },
      ],
    },
    group.id,
  );
  assert.match(pdf, /Galletas \| 2,50 USD/);
  assert.match(pdf, /Descuento \| -2,50 USD/);
  assert.match(pdf, /Miel natural \| 16,00 USD/);
  assert.match(pdf, /Entrega \| 5,00 USD/);
  assert.match(pdf, /Total de la tienda: 21,00 USD/);
  assert.match(pdf, /\(Pedidos #17 y #18\)/);
  assert.doesNotMatch(pdf, /Referencia|725/);
});

test("lots of lines produce several valid page offsets and retain the last line", () => {
  const long = {
    ...group,
    orders: [
      {
        ...group.orders[0],
        items: Array.from({ length: 110 }, (_, i) => ({
          id: "item_" + i,
          title: "Prueba de paginación " + i,
          quantity: 1,
          total: 5,
        })),
      },
      group.orders[1],
    ],
  };
  const pdf = createOrderReceiptPdf(long, group.id);
  const count = Number(/\/Count (\d+)/.exec(pdf)?.[1]);
  assert.ok(count >= 3);
  assert.match(pdf, /109/);
  const xref = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
  assert.equal(pdf.slice(xref, xref + 4), "xref");
  const offsets = pdf
    .slice(xref)
    .split("\n")
    .slice(3)
    .filter((row) => /^\d{10} 00000 n /.test(row));
  assert.equal(offsets.length, count * 2 + 4);
  offsets.forEach((row, i) => {
    const start = Number(row.slice(0, 10));
    assert.ok(pdf.slice(start).startsWith(`${i + 1} 0 obj\n`));
  });
  const mixed = {
    ...group,
    orders: [group.orders[0], { ...group.orders[1], currency_code: "cup" }],
  };
  assert.doesNotMatch(createOrderReceiptPdf(mixed, group.id), /Total del pedido:/);
});
