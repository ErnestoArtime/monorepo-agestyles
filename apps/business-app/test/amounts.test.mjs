import assert from "node:assert/strict";
import test from "node:test";
import { amountLabel, plainNumber } from "../lib/amounts.ts";

test("amounts are written the same everywhere", () => {
  assert.equal(amountLabel(9700, "cup"), "9.700 CUP");
  assert.equal(amountLabel(12.5, "usd"), "12,50 USD");
  assert.equal(amountLabel(3, "USD"), "3,00 USD");
  assert.equal(plainNumber(727.5), "727,5");
  assert.equal(plainNumber(1212.5), "1.212,5");
});
