import assert from "node:assert/strict";
import {
  CommissionValidationError,
  commissionForLine,
  ledgerBalance,
  normalizeAgentCode,
  parseAgentSaleInput,
  parseRuleInput,
  resolveRule,
  unitsToNextThreshold,
  validateWithdrawal,
} from "../src/rules.ts";

/** Rule tests for AG-06 commissions. Run with `node test/sales-commissions.test.ts`. */

const invalid = (fn: () => unknown, pattern: RegExp) =>
  assert.throws(
    fn,
    (error: unknown) => error instanceof CommissionValidationError && pattern.test(error.message),
  );

// Rule input
assert.deepEqual(parseRuleInput({ kind: "percent", value: 5 }), {
  product_id: null,
  kind: "percent",
  value: 5,
  unit_threshold: null,
});
assert.equal(
  parseRuleInput({ product_id: "prod_1", kind: "fixed", value: "2.5", unit_threshold: "10" })
    .unit_threshold,
  10,
);
invalid(() => parseRuleInput({ kind: "percent", value: 101 }), /100/);
invalid(() => parseRuleInput({ kind: "fixed", value: 2 }), /general de la tienda es un porcentaje/);
invalid(() => parseRuleInput({ product_id: "prod_1", kind: "fixed", value: 0 }), /mayor que cero/);
invalid(
  () => parseRuleInput({ product_id: "prod_1", kind: "fixed", value: 1.005 }),
  /dos decimales/,
);
invalid(() => parseRuleInput({ kind: "bonus", value: 1 }), /porcentaje o importe fijo/);
invalid(
  () => parseRuleInput({ product_id: "prod_1", kind: "percent", value: 5, unit_threshold: 10 }),
  /importe fijo/,
);
invalid(() => parseRuleInput({ kind: "fixed", value: 2, unit_threshold: 10 }), /porcentaje/);
invalid(
  () => parseRuleInput({ product_id: "prod_1", kind: "fixed", value: 2, unit_threshold: 1 }),
  /entre 2/,
);

// Precedence: product rule first, then the store-wide rule
const general = {
  id: "r_store",
  product_id: null,
  kind: "percent" as const,
  value: 10,
  unit_threshold: null,
};
const nike = {
  id: "r_nike",
  product_id: "prod_nike",
  kind: "fixed" as const,
  value: 3,
  unit_threshold: null,
};
assert.equal(resolveRule([general, nike], "prod_nike")?.id, "r_nike");
assert.equal(resolveRule([general, nike], "prod_other")?.id, "r_store");
assert.equal(resolveRule([nike], "prod_other"), null);

// Line commissions
assert.equal(
  commissionForLine(general, { product_id: "p", quantity: 2, unit_price: 19.99 }).amount,
  4,
);
assert.equal(
  commissionForLine(nike, { product_id: "prod_nike", quantity: 2, unit_price: 50 }).amount,
  6,
);
// AG-214: a percentage is earned on what the buyer paid; a fixed amount per unit does not change.
assert.equal(
  commissionForLine(general, { product_id: "p", quantity: 2, unit_price: 50, discount: 20 }).amount,
  8,
);
assert.equal(
  commissionForLine(nike, { product_id: "prod_nike", quantity: 2, unit_price: 50, discount: 20 })
    .amount,
  6,
);
assert.equal(commissionForLine(null, { product_id: "p", quantity: 1, unit_price: 10 }).amount, 0);
invalid(
  () => commissionForLine(general, { product_id: "p", quantity: 0, unit_price: 10 }),
  /Cantidad/,
);

// Cumulative threshold: 5 per completed block of 10 units
const cumulative = {
  id: "r_cum",
  product_id: "prod_c",
  kind: "fixed" as const,
  value: 5,
  unit_threshold: 10,
};
assert.equal(
  commissionForLine(cumulative, { product_id: "prod_c", quantity: 4, unit_price: 1 }, 0).amount,
  0,
);
assert.equal(
  commissionForLine(cumulative, { product_id: "prod_c", quantity: 6, unit_price: 1 }, 4).amount,
  5,
);
assert.equal(
  commissionForLine(cumulative, { product_id: "prod_c", quantity: 25, unit_price: 1 }, 7).amount,
  15,
);
assert.equal(unitsToNextThreshold(cumulative, 13), 7);
assert.equal(unitsToNextThreshold(nike, 13), null);

// Ledger and withdrawals
const entries = [
  { kind: "earned" as const, amount: 10.1 },
  { kind: "earned" as const, amount: 0.2 },
  { kind: "reversed" as const, amount: 3 },
  { kind: "withdrawn" as const, amount: 5 },
];
assert.equal(ledgerBalance(entries), 2.3);
assert.equal(validateWithdrawal("2.30", 2.3), 2.3);
invalid(() => validateWithdrawal(2.31, 2.3), /saldo disponible/);
invalid(() => validateWithdrawal(0, 2.3), /mayor que cero/);
invalid(() => validateWithdrawal(1.234, 2.3), /dos decimales/);

// Agent codes
assert.equal(normalizeAgentCode(" ana2026 "), "ANA2026");
assert.equal(normalizeAgentCode("a-1"), null);
assert.equal(normalizeAgentCode("ABCDEFGHIJKLM"), null);

// Agent sale input
const sale = parseAgentSaleInput({
  location_id: "sloc_1",
  payment_method: "cash",
  note: "  Cliente de la tienda ",
  lines: [{ offer_id: "offer_1", quantity: "2", unit_price: "19.99" }],
});
assert.equal(sale.note, "Cliente de la tienda");
assert.equal(sale.request_id, null);
assert.deepEqual(sale.lines, [{ offer_id: "offer_1", quantity: 2, unit_price: 19.99 }]);
const saleBase = { location_id: "sloc_1", payment_method: "transfer" };
const saleWithPrice = (unit_price: string | number) =>
  parseAgentSaleInput({ ...saleBase, lines: [{ offer_id: "o", quantity: 1, unit_price }] });
for (const missing of ["", "  "]) invalid(() => saleWithPrice(missing), /precio/);
for (const zero of [0, "0"]) assert.equal(saleWithPrice(zero).lines[0].unit_price, 0);
invalid(
  () => parseAgentSaleInput({ ...saleBase, payment_method: "bizum", lines: [] }),
  /efectivo o transferencia/,
);
invalid(() => parseAgentSaleInput({ ...saleBase, lines: [] }), /al menos un producto/);

// Sales made without connection (AG-226)
{
  const now = new Date("2026-12-28T12:00:00Z");
  const at = (sold_at?: string, sent_at?: string) =>
    parseAgentSaleInput(
      { ...saleBase, lines: [{ offer_id: "o", quantity: 1, unit_price: 1 }], sold_at, sent_at },
      now,
    ).sold_at?.toISOString();
  assert.equal(at(), undefined);
  assert.equal(at("2026-12-26T09:30:00Z"), "2026-12-26T09:30:00.000Z");
  invalid(() => at("2026-12-28T12:05:00Z"), /posterior/);
  invalid(() => at("2026-12-21T11:59:00Z"), /más de 7 días/);
  invalid(() => at("ayer"), /no es válida/);
  // Clock three hours ahead: sold half an hour before sending it.
  assert.equal(at("2026-12-28T14:30:00Z", "2026-12-28T15:00:00Z"), "2026-12-28T11:30:00.000Z");
  // Clock corrected between selling and sending: never in the future.
  assert.equal(at("2026-12-28T15:00:00Z", "2026-12-28T12:00:00Z"), "2026-12-28T12:00:00.000Z");
}
invalid(
  () =>
    parseAgentSaleInput({ ...saleBase, lines: [{ offer_id: "o", quantity: 0, unit_price: 1 }] }),
  /entero entre 1/,
);
invalid(
  () =>
    parseAgentSaleInput({
      ...saleBase,
      lines: [{ offer_id: "o", quantity: 1, unit_price: 1.234 }],
    }),
  /dos decimales/,
);
invalid(
  () =>
    parseAgentSaleInput({
      ...saleBase,
      lines: [
        { offer_id: "o", quantity: 1, unit_price: 1 },
        { offer_id: "o", quantity: 2, unit_price: 1 },
      ],
    }),
  /una vez/,
);

// Reports (AG-06 phase 3)
{
  const { buildSalesReport, parseSalesFilters, salesServiceFilters, salesToCsv } =
    await import("../src/reports.ts");
  const sales = [
    {
      id: "s1",
      agent_id: "a1",
      source: "manual",
      payment_method: "cash",
      status: "paid",
      currency_code: "usd",
      total: "30",
      created_at: "2026-11-17T10:00:00Z",
      lines: [
        {
          product_id: "p1",
          title: "Camiseta",
          sku: "C-1",
          quantity: 2,
          unit_price: 15,
          commission: 1.5,
        },
      ],
    },
    {
      id: "s2",
      agent_id: "a2",
      source: "manual",
      payment_method: "transfer",
      status: "paid",
      currency_code: "usd",
      total: 12,
      created_at: "2026-11-17T22:00:00Z",
      lines: [
        {
          product_id: "p2",
          title: "=SUMA(A1)",
          sku: null,
          quantity: 1,
          unit_price: 12,
          commission: 0.6,
        },
      ],
    },
    {
      id: "s3",
      agent_id: "a1",
      source: "manual",
      payment_method: "cash",
      status: "reversed",
      currency_code: "usd",
      total: 99,
      created_at: "2026-11-18T09:00:00Z",
      lines: [{ product_id: "p1", quantity: 9, unit_price: 11 }],
    },
  ];
  const pending = { ...sales[0], id: "s4", status: "pending", agent_id: "member:private" };
  const report = buildSalesReport([...sales, pending]);
  const history = salesToCsv([pending], new Map());
  assert.match(history, /Venta directa;Efectivo;Pendiente/);
  assert.doesNotMatch(history, /member:private/);
  assert.deepEqual(parseSalesFilters({ from: "2026-02-29" }), {});
  assert.equal(
    salesServiceFilters("sel", parseSalesFilters({ source: "manual" })).source,
    "manual",
  );
  assert.deepEqual(report.totals, { count: 2, total: 42, commission: 2.1 });
  assert.deepEqual(report.days, [{ date: "2026-11-17", count: 2, total: 42 }]);
  assert.equal(report.agents[0].agent_id, "a1");
  assert.equal(report.products[0].product_id, "p1");
  assert.equal(report.products[0].units, 2);

  const filters = parseSalesFilters({
    from: "2026-11-18",
    to: "2026-11-01",
    payment_method: "cash",
  });
  assert.equal(filters.from?.toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(filters.to?.toISOString(), "2026-11-19T04:59:59.999Z");
  assert.deepEqual(parseSalesFilters({ from: "18/11/2026", payment_method: "x" }), {});
  assert.deepEqual(Object.keys(salesServiceFilters("sel", filters, "a1")).sort(), [
    "agent_id",
    "created_at",
    "payment_method",
    "seller_id",
  ]);

  const csv = salesToCsv(sales, new Map([["a1", "ana@tienda.com"]]));
  assert.ok(csv.startsWith("\uFEFFFecha (La Habana);Venta;Gestor"));
  assert.match(csv, /ana@tienda\.com;Efectivo;Cobrada;Camiseta;C-1;2;15\.00;30\.00;1\.50;USD/);
  assert.match(csv, /'=SUMA\(A1\)/);
  assert.match(csv, /Revertida/);
}

console.log("sales-commissions rules: ok");
