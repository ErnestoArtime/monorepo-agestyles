import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(/^\.\.?\/[\w-]+$/.test(name) ? `${name}.ts` : name, context),
});
const { cupChanges, cupGroups, cupValue } = await import("../lib/cup-drafts.ts");
hooks.deregister();

const row = (offer_id, variant, cup_price = null, product_id = "p1") => ({
  offer_id,
  product_id,
  title: product_id === "p1" ? "Pantalón" : "Gorra",
  variant,
  usd: 10,
  cup_price,
});

test("pesos are read as they are written", () => {
  for (const [text, value] of [
    ["", null],
    ["5000", 5000],
    ["5.000", 5000],
    ["1 250 000", 1250000],
    ["4500,50", 4501],
    ["cinco", "invalid"],
  ])
    assert.equal(cupValue(text), value, text);
});

test("every price typed is kept and sent together; what did not change is not", () => {
  const rows = [row("a", "S", 5000), row("b", "M"), row("c", "L", 7000)];
  assert.deepEqual(cupChanges(rows, { a: "5.000", b: "6000", c: "" }), [
    { offer_id: "b", cup_price: 6000 },
    { offer_id: "c", cup_price: null },
  ]);
});

test("variants go under their product and the search ignores accents", () => {
  const rows = [row("a", "S"), row("d", null, null, "p2"), row("b", "M")];
  assert.deepEqual(
    cupGroups(rows, "pantalon m").map(({ rows: found }) => found.length),
    [2],
  );
  assert.equal(cupGroups(rows, "").length, 2);
});
