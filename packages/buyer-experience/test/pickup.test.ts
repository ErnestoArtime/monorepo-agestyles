import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./shipping-plan" ? "./shipping-plan.ts" : specifier, context),
});
const { onlyChoices, optionsFor, receiveChoices } = await import("../src/lib/pickup.ts");

const pickup = { id: "p", name: "Recogida en tienda", amount: 0 };
const home = { id: "d", name: "Entrega a domicilio", amount: 3 };
const far = { ...home, amount: undefined, delivery_unavailable: "municipality" };

test("each store offers its own ways to get the order", () => {
  assert.deepEqual(receiveChoices(["a", "b", "c"], { a: [pickup, home], b: [home], c: [pickup] }), {
    a: ["delivery", "pickup"],
    b: ["delivery"],
    c: ["pickup"],
  });
  assert.deepEqual(receiveChoices(null, {}), {});
  assert.deepEqual(receiveChoices(["a"], {}), { a: ["delivery"] });
});

test("delivery without a price yet still counts: the address is not known", () => {
  assert.deepEqual(receiveChoices(["a"], { a: [pickup, far] }), { a: ["delivery", "pickup"] });
});

test("one store can be picked up and another deliver; all options when the way is not possible", () => {
  const options = { a: [pickup, home], b: [pickup, home], c: [pickup, far] };
  const offered = optionsFor({ a: "pickup", b: "delivery", c: "delivery" }, options);
  assert.deepEqual(offered, { a: [pickup], b: [home], c: [pickup, far] });
  assert.deepEqual(onlyChoices(offered), { a: "p", b: "d", c: "p" });
});
