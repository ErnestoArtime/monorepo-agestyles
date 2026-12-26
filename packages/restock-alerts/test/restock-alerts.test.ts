import assert from "node:assert/strict";
import {
  RestockValidationError,
  parseRequestInput,
  parseWatchInput,
  summarizeDemand,
} from "../src/rules.ts";

/** Rule tests for AG-164. Run with `node test/restock-alerts.test.ts`. */
const product_id = "prod_01ABCDEFGH";
const variant_id = "variant_01ABCDEFGH";
assert.deepEqual(parseRequestInput({ product_id, variant_id, customer_id: "cus_x" }), {
  product_id,
  variant_id,
});
for (const body of [null, {}, { product_id }, { product_id: "x", variant_id }])
  assert.throws(() => parseRequestInput(body), RestockValidationError);
assert.deepEqual(parseWatchInput({ product_id, enabled: false }), { product_id, enabled: false });
assert.throws(() => parseWatchInput({ product_id, enabled: "sí" }), RestockValidationError);

const now = new Date("2026-12-26T12:00:00Z");
const row = (id: string, product: string, variant: string, customer: string, extra = {}) => ({
  id,
  product_id: product,
  variant_id: variant,
  customer_id: customer,
  notified_at: null,
  canceled_at: null,
  created_at: "2026-12-20T12:00:00Z",
  ...extra,
});
const demand = summarizeDemand(
  [
    row("1", "a", "s", "ana"),
    row("2", "a", "m", "ana"),
    row("3", "a", "m", "luis"),
    row("4", "a", "m", "eva", { notified_at: now, created_at: "2026-10-01T00:00:00Z" }),
    row("5", "b", "u", "ana", { canceled_at: now }),
    row("6", "c", "u", "ana"),
  ],
  now,
);
assert.deepEqual(
  demand.map((d) => [d.product_id, d.waiting, d.total, d.recent]),
  [
    ["a", 2, 3, 2],
    ["c", 1, 1, 1],
    ["b", 0, 1, 1],
  ],
);
assert.deepEqual(demand[0]!.variants, [
  { variant_id: "m", waiting: 2 },
  { variant_id: "s", waiting: 1 },
]);
console.log("restock-alerts rules: ok");
