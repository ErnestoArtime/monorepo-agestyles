import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./line-discount" ? "./line-discount.ts" : specifier, context),
});
const { cartProblems, linesByStore, problemMessage } = await import("../src/lib/cart-stock.ts");

const line = (id: string, offer: string, quantity = 1) => ({
  id,
  quantity,
  product_title: `Producto ${id}`,
  metadata: { offer_id: offer },
});
const moda = { id: "sel_a", name: "Moda" };
const bodega = { id: "sel_b", name: "Bodega" };
const offer = (seller: typeof moda, units: number | null, in_stock = units !== 0) => ({
  seller_id: seller.id,
  seller,
  in_stock,
  inventory_quantity: units,
});

test("marks what is sold out, withdrawn or short, and nothing without an answer", () => {
  const lines = [line("1", "a"), line("2", "b"), line("3", "c", 3), line("4", "d", 9)];
  const offers = new Map([
    ["a", offer(moda, 0)],
    ["c", offer(moda, 2)],
    ["d", offer(moda, null)],
  ]);
  assert.deepEqual(
    [...cartProblems(lines, offers)],
    [
      ["1", { left: 0, note: "Agotado" }],
      ["2", { left: 0, note: "Ya no está a la venta" }],
      ["3", { left: 2, note: "Solo quedan 2 unidades" }],
    ],
  );
  assert.equal(cartProblems(lines, null).size, 0);
});

test("the same offer in two lines shares its units", () => {
  const lines = [line("1", "a", 2), line("2", "a", 2)];
  assert.equal(cartProblems(lines, new Map([["a", offer(moda, 3)]])).size, 2);
  assert.equal(cartProblems(lines, new Map([["a", offer(moda, 4)]])).size, 0);
});

test("the message names the product and says what to do", () => {
  const lines = [line("1", "a"), line("2", "b", 5)];
  const say = (offers: Map<string, ReturnType<typeof offer>>) =>
    problemMessage(lines, cartProblems(lines, offers));
  assert.equal(
    say(
      new Map([
        ["a", offer(moda, 5)],
        ["b", offer(moda, 5)],
      ]),
    ),
    null,
  );
  assert.equal(
    say(
      new Map([
        ["a", offer(moda, 0)],
        ["b", offer(moda, 5)],
      ]),
    ),
    "«Producto 1»: agotado. Quítalo para seguir.",
  );
  assert.equal(
    say(
      new Map([
        ["a", offer(moda, 1)],
        ["b", offer(moda, 1)],
      ]),
    ),
    "«Producto 2»: solo queda 1 unidad. Baja la cantidad para seguir.",
  );
  assert.match(say(new Map()) ?? "", /2 productos.*«Producto 1», «Producto 2»/);
});

test("groups the cart by store in the order it was filled", () => {
  const lines = [line("1", "x"), line("2", "a"), line("3", "b"), line("4", "a")];
  const offers = new Map([
    ["a", offer(moda, 5)],
    ["b", offer(bodega, 5)],
  ]);
  assert.deepEqual(
    linesByStore(lines, offers).map(({ store, lines }) => [store?.name, lines.map((l) => l.id)]),
    [
      ["Moda", ["2", "4"]],
      ["Bodega", ["3"]],
      [undefined, ["1"]],
    ],
  );
  assert.equal(linesByStore(lines, null).length, 1);
});
