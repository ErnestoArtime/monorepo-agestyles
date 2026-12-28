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

test("pickup is offered only when every store of the cart has it", () => {
  assert.deepEqual(receiveChoices(["a"], { a: [pickup, home] }), ["delivery", "pickup"]);
  assert.deepEqual(receiveChoices(["a", "b"], { a: [pickup, home], b: [home] }), ["delivery"]);
  assert.deepEqual(receiveChoices(["a", "b"], { a: [pickup], b: [pickup] }), ["pickup"]);
  assert.deepEqual(receiveChoices(null, {}), ["delivery"]);
});

test("delivery without a price yet still counts: the address is not known", () => {
  assert.deepEqual(receiveChoices(["a"], { a: [pickup, far] }), ["delivery", "pickup"]);
});

test("each store shows its options for the chosen way, or all when it has none", () => {
  const options = { a: [pickup, home], b: [pickup, far] };
  assert.deepEqual(optionsFor("pickup", options), { a: [pickup], b: [pickup] });
  assert.deepEqual(optionsFor("delivery", options), { a: [home], b: [pickup, far] });
  assert.deepEqual(onlyChoices(optionsFor("pickup", options)), { a: "p", b: "p" });
});
