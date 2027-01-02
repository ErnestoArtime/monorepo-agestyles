import assert from "node:assert/strict";
import test from "node:test";
import { formatPrice } from "../src/lib/format-price.ts";

const uncached = (amount: number, currency: string) =>
  new Intl.NumberFormat("es-ES", {
    style: "currency",
    currencyDisplay: "code",
    currency: currency.toUpperCase(),
  }).format(amount);

test("los importes siguen exactamente el formato Intl incluyendo cero y moneda", () => {
  for (const currency of ["usd", "USD", "CUP", "EUR", "JPY", "KWD"]) {
    for (const amount of [0, -0, -3.25, 0.005, 1234567.89, NaN, Infinity]) {
      assert.equal(formatPrice(amount, currency), uncached(amount, currency));
    }
  }
  assert.equal(formatPrice(undefined, "USD"), "—");
  assert.equal(formatPrice(1, undefined), "—");
  assert.equal(formatPrice(1, ""), "—");
  assert.throws(() => formatPrice(1, "invalid"), RangeError);
});

test("no mezclar monedas al superar el límite de reutilización", () => {
  for (const currency of [
    "USD",
    "EUR",
    "CUP",
    "JPY",
    "KWD",
    "CAD",
    "AUD",
    "GBP",
    "CHF",
    "MXN",
    "BRL",
    "CLP",
    "COP",
    "ARS",
    "CNY",
    "HKD",
    "KRW",
    "NZD",
    "INR",
    "EGP",
  ])
    assert.equal(formatPrice(12.345, currency), uncached(12.345, currency));
  assert.equal(formatPrice(12.345, "USD"), uncached(12.345, "USD"));
  assert.equal(formatPrice(0, "CUP"), uncached(0, "CUP"));
});
