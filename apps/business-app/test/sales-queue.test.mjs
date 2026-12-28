import assert from "node:assert/strict";
import test from "node:test";
import {
  isTooOld,
  outcomeOf,
  parseSale,
  pricesDate,
  saleBody,
  saleKey,
  salesOf,
  sendPending,
  withoutSold,
} from "../lib/sales-queue.ts";
import { withTimeout } from "../lib/network.ts";

const ana = { member_id: "mem_ana", seller_id: "sel_moda" };
const sale = (request_id, minute, more = {}) => ({
  ...ana,
  request_id,
  sold_at: `2026-12-28T10:${minute}:00.000Z`,
  location_id: "loc",
  payment_method: "cash",
  lines: [{ offer_id: "camisa", title: "Camisa", quantity: 1, unit_price: 10 }],
  status: "pending",
  ...more,
});
const http = (status, message = "") => Object.assign(new Error(message), { status });
const cut = () => new TypeError("Failed to fetch");

/** A phone: its storage by key, and a server that answers what `answer` says. */
function phone(sales, answer = () => undefined, stillOpen = () => true) {
  const stored = new Map(sales.map((item) => [saleKey(item), JSON.stringify(item)]));
  const sent = [];
  const list = async (owner = ana) =>
    [...stored]
      .filter(([key]) => key.startsWith(salesOf(owner.member_id, owner.seller_id)))
      .flatMap(([, raw]) => parseSale(raw, owner) ?? []);
  return {
    sent,
    list,
    run: () =>
      sendPending({
        list,
        save: async (item) => void stored.set(saleKey(item), JSON.stringify(item)),
        remove: async (item) => void stored.delete(saleKey(item)),
        stillOpen,
        explain: (cause) => cause.message,
        send: async (item) => {
          sent.push(item.request_id);
          const cause = answer(item, sent.length);
          if (cause) throw cause;
        },
      }),
  };
}

test("sends oldest first, one at a time, and leaves nothing behind", async () => {
  const device = phone([sale("b", 20), sale("c", 30), sale("a", 10)]);
  assert.equal(await device.run(), true);
  assert.deepEqual(device.sent, ["a", "b", "c"]);
  assert.deepEqual(await device.list(), []);
});

test("a cut keeps the sale with the same request_id and does not skip it", async () => {
  const device = phone([sale("a", 10), sale("b", 20)], (_, attempt) => attempt === 1 && cut());
  assert.equal(await device.run(), false);
  assert.deepEqual(device.sent, ["a"]);
  assert.deepEqual(
    (await device.list()).map(({ request_id, status }) => [request_id, status]),
    [
      ["a", "pending"],
      ["b", "pending"],
    ],
  );
  await device.run();
  assert.deepEqual(device.sent, ["a", "a", "b"]);
});

test("a refused sale waits for review with its reason and the rest goes on", async () => {
  const device = phone(
    [sale("a", 10), sale("b", 20)],
    ({ request_id }) => request_id === "a" && http(400, "No hay suficiente stock"),
  );
  assert.equal(await device.run(), true);
  const [left] = await device.list();
  assert.equal(left.request_id, "a");
  assert.equal(left.status, "review");
  assert.equal(left.reason, "No hay suficiente stock");
  await device.run();
  assert.deepEqual(device.sent, ["a", "b"], "it is not sent again by itself");
});

test("a sale the server keeps breaking with ends in review instead of blocking the others", async () => {
  const device = phone(
    [sale("a", 10), sale("b", 20)],
    ({ request_id }) => request_id === "a" && http(500, "x"),
  );
  for (let round = 0; round < 4; round += 1) assert.equal(await device.run(), false);
  assert.equal(await device.run(), true);
  assert.equal((await device.list())[0].status, "review");
  assert.equal(device.sent.at(-1), "b");
});

test("never sends another person's or another store's sales, nor after leaving", async () => {
  const other = sale("x", 5, { member_id: "mem_luis" });
  const elsewhere = sale("y", 6, { seller_id: "sel_bodega" });
  const device = phone([other, elsewhere, sale("a", 10)]);
  await device.run();
  assert.deepEqual(device.sent, ["a"]);
  assert.equal((await device.list({ member_id: "mem_luis" })).length, 1);
  assert.equal((await device.list({ member_id: "mem_ana" })).length, 1, "all of her stores");
  assert.equal(parseSale(JSON.stringify(other), ana), null);
  assert.equal(parseSale("{broken", ana), null);

  let open = true;
  const left = phone(
    [sale("a", 10), sale("b", 20)],
    () => void (open = false),
    () => open,
  );
  assert.equal(await left.run(), false);
  assert.deepEqual(left.sent, ["a"]);
});

test("tells a sale to repeat from one to review", () => {
  for (const cause of [cut(), http(401), http(429), http(502), http(503), http(504), http(522)])
    assert.equal(outcomeOf(cause), "later");
  for (const cause of [http(500), http(409)]) assert.equal(outcomeOf(cause), "failed");
  for (const cause of [http(400), http(403), http(404)]) assert.equal(outcomeOf(cause), "review");
});

test("sends the real time and the clock of the phone, and never the note by itself", () => {
  const body = saleBody(sale("a", 10), new Date("2026-12-28T12:00:00Z"));
  assert.equal(body.sold_at, "2026-12-28T10:10:00.000Z");
  assert.equal(body.sent_at, "2026-12-28T12:00:00.000Z");
  assert.equal(body.member_id, "mem_ana");
  assert.equal(body.note, undefined);
  assert.deepEqual(body.lines, [{ offer_id: "camisa", quantity: 1, unit_price: 10 }]);
  assert.equal(isTooOld(sale("a", 10), new Date("2027-01-04T10:00:00Z")), false);
  assert.equal(isTooOld(sale("a", 10), new Date("2027-01-04T10:11:00Z")), true);
});

test("the stock on screen discounts what waits to be sent, in its warehouse and never below 0", () => {
  const offers = [
    { id: "camisa", available: { loc: 2, otro: 5 } },
    { id: "gorra", available: { loc: 1 } },
  ];
  assert.deepEqual(withoutSold(offers, [sale("a", 10), sale("b", 20), sale("c", 30)]), [
    { id: "camisa", available: { loc: 0, otro: 5 } },
    { id: "gorra", available: { loc: 1 } },
  ]);
  assert.equal(offers[0].available.loc, 2);
});

test("says how old the prices are", () => {
  const now = new Date(2026, 11, 28, 12, 0);
  assert.equal(
    pricesDate(new Date(2026, 11, 28, 10, 32).toISOString(), now),
    "Precios de hoy, 10:32",
  );
  assert.equal(
    pricesDate(new Date(2026, 11, 27, 9, 5).toISOString(), now),
    "Precios de ayer, 09:05",
  );
  assert.match(pricesDate(new Date(2026, 11, 20, 9, 5).toISOString(), now), /^Precios del 20 dic/);
});

test("a request that never answers counts as a cut", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 5), (cause) => {
    assert.equal(outcomeOf(cause), "later");
    return true;
  });
  assert.equal(await withTimeout(Promise.resolve(1), 1000), 1);
});
