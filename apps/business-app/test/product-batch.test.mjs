import assert from "node:assert/strict";
import test from "node:test";
import { priceLine, pricePlan, runBatch } from "../lib/product-batch.ts";

const products = [
  { id: "p1", title: "Blusa", variants: [{ id: "a" }, { id: "b" }] },
  { id: "p2", title: "Gorra", variants: [{ id: "c" }] },
];
const offers = [
  { product_id: "p1", variant_id: "a", price: 10 },
  { product_id: "p1", variant_id: "b", price: 12.35 },
];
const plan = (kind, value, down = false) => pricePlan(products, offers, { kind, value, down });

test("the preview holds the final price of each variant", () => {
  const up = plan("percent", "10");
  assert.deepEqual(
    up.plan.map(({ id, rows }) => [id, rows.map(({ to }) => to)]),
    [["p1", [11, 13.59]]],
  );
  assert.deepEqual([up.unpriced, up.problem], [1, null]);
  assert.equal(priceLine(up.plan[0]), "10,00–12,35 → 11,00–13,59 USD");
  assert.deepEqual(
    plan("amount", "2,5", true).plan[0].rows.map(({ to }) => to),
    [7.5, 9.85],
  );
});

test("a fixed price also reaches what had none, and skips what already has it", () => {
  const { plan: rows, unpriced } = plan("fixed", "10");
  assert.deepEqual(rows[0].rows, [{ variant_id: "b", from: 12.35, to: 10 }]);
  assert.equal(priceLine(rows[1]), "sin precio → 10,00 USD");
  assert.equal(unpriced, 0);
});

test("what cannot be charged is refused before sending anything", () => {
  assert.match(plan("amount", "11", true).problem, /«Blusa» quedaría en -1,00 USD/);
  assert.match(plan("percent", "").problem, /porcentaje/);
  assert.match(plan("percent", "-5").problem, /porcentaje/);
  assert.match(plan("amount", "1,234").problem, /dos decimales/);
  assert.match(
    pricePlan([products[1]], offers, { kind: "percent", value: "5", down: false }).problem,
    /Ninguno tiene precio/,
  );
});

test("one failure does not stop the others; losing the connection leaves the rest for later", async () => {
  const done = [];
  const options = (offline) => ({
    onProgress: () => {},
    explain: (cause) => cause.message,
    isOffline: () => offline,
  });
  const job = async (id) => {
    if (id === "2") throw new Error("no");
    done.push(id);
  };
  assert.deepEqual(await runBatch(["1", "2", "3"], job, options(false)), [
    { id: "2", message: "no" },
  ]);
  assert.deepEqual(done, ["1", "3"]);
  assert.equal((await runBatch(["1", "2", "3"], job, options(true))).length, 2);
});
