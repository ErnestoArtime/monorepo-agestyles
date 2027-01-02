import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./line-discount" ? "./line-discount.ts" : specifier, context),
});
const { cartOfferRead, cartOfferReadKey, createCartOfferReadGuard, stillDescribes } =
  await import("../src/lib/cart-offer-read.ts");

const cart = (quantity = 1, offer = "offer-a") => ({
  id: "cart-a",
  region_id: "region-a",
  customer_id: "customer-a",
  sales_channel_id: "channel-a",
  items: [{ id: "line-a", quantity, metadata: { offer_id: offer } }],
});

test("read key changes with quantity, offer, region, customer, channel, cart and empty items", () => {
  const base = cart();
  const variants = [
    cart(2),
    cart(1, "offer-b"),
    { ...base, region_id: "region-b" },
    { ...base, customer_id: "customer-b" },
    { ...base, sales_channel_id: "channel-b" },
    { ...base, id: "cart-b" },
    { ...base, items: [{ id: "line-b", quantity: 1, metadata: { offer_id: "offer-a" } }] },
    { ...base, items: [] },
    null,
  ];
  for (const changed of variants)
    assert.notEqual(cartOfferReadKey(changed), cartOfferReadKey(base));
  assert.equal(cartOfferReadKey(cart()), cartOfferReadKey(base));
});

test("read guard rejects an old snapshot even before its replacement request starts", () => {
  const guard = createCartOfferReadGuard();
  const ticket = guard.begin(cartOfferReadKey(cart(1)));
  assert.equal(guard.accepts(ticket, cartOfferReadKey(cart(2))), false);
  assert.equal(guard.accepts(ticket, cartOfferReadKey(null)), false);
});

test("inverted responses for same cart and differing quantity cannot overwrite newer stock", async () => {
  const guard = createCartOfferReadGuard();
  let current = cartOfferReadKey(cart(1));
  let seen: number | null = null;
  const begin = () => {
    const ticket = guard.begin(current);
    return (value: number | null) => {
      if (value !== null && guard.accepts(ticket, current)) seen = value;
    };
  };
  const old = begin();
  current = cartOfferReadKey(cart(2));
  const newer = begin();
  newer(1);
  old(10);
  assert.equal(seen, 1);
  // A newer failure should not allow an older success to change the visible state.
  const late = begin();
  const failed = begin();
  failed(null);
  late(5);
  assert.equal(seen, 1);
});

test("concurrent same-key checks and clear/reopen cannot admit an old completion", () => {
  const guard = createCartOfferReadGuard();
  const key = cartOfferReadKey(cart());
  const previous = guard.begin(key);
  const latest = guard.begin(key);
  assert.equal(guard.accepts(latest, key), true);
  assert.equal(guard.accepts(previous, key), false);
  guard.begin(cartOfferReadKey(null));
  const reopened = guard.begin(key);
  assert.equal(guard.accepts(reopened, key), true);
  assert.equal(guard.accepts(latest, key), false);
});

test("the last read stays while the quantity changes, never for another cart or a new product", () => {
  const read = cartOfferRead(cart());
  assert.equal(stillDescribes(read, cart(5)), true);
  assert.equal(stillDescribes(read, { ...cart(), items: [] }), true);
  assert.equal(stillDescribes(read, cart(1, "offer-b")), false);
  for (const other of [
    { ...cart(), id: "cart-b" },
    { ...cart(), region_id: "region-b" },
    { ...cart(), customer_id: "customer-b" },
    { ...cart(), sales_channel_id: "channel-b" },
    null,
  ])
    assert.equal(stillDescribes(read, other), false);
});
