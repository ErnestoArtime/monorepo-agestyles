import assert from "node:assert/strict";
import { test } from "node:test";
import { getBuyerOrderGroup, orderAmounts } from "@agestyles/api-client/buyer-orders";

const order = (changes = {}) => ({
  id: "order_1",
  display_id: 9,
  currency_code: "usd",
  status: "pending",
  total: 17,
  shipping_total: 5,
  items: [{ id: "a", title: "Cargador", quantity: 2, total: 12, original_total: 12 }],
  ...changes,
});
const adds = (amounts: ReturnType<typeof orderAmounts>) =>
  Math.round(
    (amounts.subtotal + amounts.shipping - amounts.discount + amounts.adjustment) * 100,
  ) / 100;

test("without discount there is nothing to explain", () => {
  const { lines, discount, adjustment } = orderAmounts(order());
  assert.deepEqual([lines[0].amount, discount, adjustment], [12, 0, 0]);
});

test("a line paid whole by a coupon keeps what it cost, and everything adds up", () => {
  const amounts = orderAmounts(
    order({
      total: 11.9,
      shipping_total: 0,
      items: [
        { id: "a", title: "Galletas", quantity: 1, total: 0, original_total: 2.5 },
        { id: "b", title: "Café", quantity: 3, total: 11.9, original_total: 13.2 },
      ],
    }),
  );
  assert.deepEqual(
    amounts.lines.map(({ amount }) => amount),
    [2.5, 13.2],
  );
  assert.equal(amounts.discount, 3.8);
  assert.equal(adds(amounts), 11.9);
});

test("an older server without the original price, or a credit of the order, still adds up", () => {
  const old = orderAmounts(order({ items: [{ id: "a", title: "X", quantity: 1, total: 12 }] }));
  assert.deepEqual([old.subtotal, old.discount, adds(old)], [12, 0, 17]);
  const credited = orderAmounts(order({ total: 14 }));
  assert.deepEqual([credited.adjustment, adds(credited)], [-3, 14]);
});

test("the stores' orders come in the order of their numbers", async () => {
  const client = {
    fetch: async () => ({
      order_group: { orders: [order({ display_id: 10 }), order({ display_id: 9 })] },
    }),
  };
  const { order_group } = await getBuyerOrderGroup(client as never, "og_1");
  assert.deepEqual(
    order_group.orders.map(({ display_id }) => display_id),
    [9, 10],
  );
});
