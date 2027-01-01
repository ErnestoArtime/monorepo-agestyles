import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      context.parentURL?.includes("/business-app/lib/") && specifier.startsWith("./")
        ? `${specifier}.ts`
        : specifier,
      context,
    ),
});
const { periodDays } = await import("../lib/periods.ts");
const { money } = await import("../lib/admin.ts");
const { customerOrderStatus, customerProblem, findCustomers } = await import("../lib/customers.ts");
const { commissionError, manualSaleText, unitPrice } = await import("../lib/commissions.ts");
const { saleBody } = await import("../lib/sales-queue.ts");

test("the periods are days of La Habana, not of the phone", () => {
  // 21:30 of the 29th in La Habana.
  const night = new Date("2026-12-30T02:30:00Z");
  assert.equal(periodDays("1", night), "from=2026-12-29&to=2026-12-29");
  assert.equal(periodDays("7", night), "from=2026-12-23&to=2026-12-29");
  assert.equal(periodDays("month", night), "from=2026-12-01&to=2026-12-29");
});

test("whole pesos have no cents and a price below zero is not a price (AG-304)", () => {
  assert.equal(money(16490, "cup").replace(/\s/g, " "), "16.490 CUP");
  assert.equal(money(23, "usd").replace(/\s/g, " "), "23,00 USD");
  assert.deepEqual(["12,5", " 3 ", "-3", "", "1,234", "x"].map(unitPrice), [
    12.5,
    3,
    null,
    null,
    null,
    null,
  ]);
});

test("the sheet of a customer and Comisiones say what happened (AG-304)", () => {
  const order = { status: "pending", stage: "delivered", payment: "paid" };
  assert.equal(customerOrderStatus(order), "Entregado · Cobrado");
  assert.equal(customerOrderStatus({ status: "pending" }), "");
  assert.equal(customerOrderStatus({ status: "canceled", stage: "canceled" }), "Cancelado");
  for (const message of [
    "El porcentaje no puede superar el 100 %.",
    "La comisión debe ser mayor que cero.",
  ])
    assert.equal(commissionError({ status: 400, message }, "No se pudo guardar."), message);
});

test("a customer is found by name without accents or by phone", () => {
  const list = [
    { key: "5351234567", name: "Rosa Díaz", phone: "+5351234567" },
    { key: "cus_1", name: null, phone: null },
  ];
  assert.equal(findCustomers(list, "diaz")[0], list[0]);
  assert.equal(findCustomers(list, "5123 4567")[0], list[0]);
  assert.deepEqual(findCustomers(list, " "), []);
  assert.deepEqual(findCustomers(list, "12"), []);
});

test("a new customer needs a name and a phone the server will accept", () => {
  assert.equal(customerProblem({ name: "Rosa", phone: "+53 5123-4567" }), "");
  assert.match(customerProblem({ name: " ", phone: "51234567" }), /nombre/);
  for (const phone of ["", "1234567", "rosa 51234567"])
    assert.match(customerProblem({ name: "Rosa", phone }), /teléfono/);
});

test("the customer travels with a sale kept on the phone", () => {
  const customer = { name: "Rosa", phone: "51234567" };
  assert.deepEqual(saleBody({ lines: [], customer }, new Date()).customer, customer);
});

test("the shared summary says nothing about the commission", () => {
  const text = manualSaleText(
    {
      created_at: "2026-12-29T15:00:00Z",
      status: "paid",
      payment_method: "cash",
      total: 32,
      lines: [{ title: "Guayabera S", sku: null, quantity: 2, unit_price: 16, commission: 2.56 }],
    },
    "Moda Malecón",
  );
  assert.match(text, /2 × Guayabera S · 32,00/);
  assert.match(text, /Moda Malecón/);
  assert.match(text, /Efectivo/);
  assert.doesNotMatch(text, /2,56|omisi/);
});
