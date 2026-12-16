import assert from "node:assert/strict";
import type { StoreClient } from "../src/transport.ts";
import { confirmOrderQuoteForReview, createOrderQuote } from "../src/order-quotes.ts";

const calls: { path: string; body: unknown }[] = [];
const conflict = Object.assign(new Error("Conflict"), { status: 409 });
const network = new TypeError("Network request failed");
let next: unknown = conflict;
const client = {
  async fetch<T>(
    path: Parameters<StoreClient["fetch"]>[0],
    request?: Parameters<StoreClient["fetch"]>[1],
  ): Promise<T> {
    calls.push({ path: String(path), body: request?.body });
    if (next instanceof Error) throw next;
    return next as T;
  },
} satisfies StoreClient;

assert.deepEqual(await confirmOrderQuoteForReview(client, "oq_demo", 1), {
  status: "review_required",
});
assert.equal(calls.length, 1);
assert.deepEqual(calls[0], { path: "/store/order-quotes/oq_demo/accept", body: { revision: 1 } });

next = { quote: { id: "oq_demo", revision: 2, total: 5000 } };
const reviewed = await createOrderQuote(client, { cartId: "cart_demo", idempotencyKey: "demo" });
assert.equal(reviewed.quote.revision, 2);
assert.equal(reviewed.quote.total, 5000);
assert.deepEqual(calls[1], { path: "/store/order-quotes", body: { cart_id: "cart_demo" } });
assert.equal(calls.length, 2);

next = { status: "accepted", revision: 2, order_group_id: "group_demo", orders: [] };
assert.equal(
  (await confirmOrderQuoteForReview(client, reviewed.quote.id, reviewed.quote.revision)).status,
  "accepted",
);
assert.deepEqual(calls[2].body, { revision: 2 });

next = network;
await assert.rejects(confirmOrderQuoteForReview(client, "oq_demo", 2), { name: "TypeError" });
assert.equal(calls.length, 4);
console.log("api-client order-quote-review: ok");
