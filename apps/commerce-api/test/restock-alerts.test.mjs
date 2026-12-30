import assert from "node:assert/strict";
import { test } from "node:test";
import "./fixtures/relative-ts.mjs";

const {
  watchedResponse,
  cancelResponse,
  demandResponse,
  notifyRestocked,
  requestResponse,
  setWatchedResponse,
} = await import("../src/lib/restock-alerts.ts");
const { parseCatalogQuery, queryCatalog } = await import("../src/lib/storefront-catalog.ts");

/** AG-164/AG-184: server flow with in-memory stand-ins for the query graph, the module and the avisos. */
const SHIRT = "prod_01SHIRT0001";
const HAT = "prod_01HAT000001";
const S = "variant_01SIZES001";
const M = "variant_01SIZEM001";
const ONE = "variant_01HATONE01";
const OWN = "sel_own";
const OTHER = "sel_other";

function world() {
  const products = [
    {
      id: SHIRT,
      title: "Camisa",
      status: "published",
      variants: [
        { id: S, title: "S" },
        { id: M, title: "M" },
      ],
    },
    { id: HAT, title: "Sombrero", status: "published", variants: [{ id: ONE, title: "Default" }] },
  ];
  // The first store sells both; the other one, only the shirt in S.
  const offers = [
    { seller_id: OWN, product_id: SHIRT, variant_id: S },
    { seller_id: OWN, product_id: SHIRT, variant_id: M },
    {
      seller_id: OWN,
      product_id: HAT,
      variant_id: ONE,
      inventory_item_link: { inventory_item_id: "i_hat" },
    },
    { seller_id: OTHER, product_id: SHIRT, variant_id: S },
  ];
  const watched = [];
  const requests = [];
  const sent = [];
  const movements = [];
  const open = (row) => !row.notified_at && !row.canceled_at;
  const service = {
    choicesOf: async (ids) => watched.filter((row) => ids.includes(row.product_id)),
    setWatched: async (seller_id, product_id, mode) => {
      const row = watched.find((w) => w.seller_id === seller_id && w.product_id === product_id);
      if (row) row.mode = mode;
      else watched.push({ seller_id, product_id, mode });
    },
    pendingOf: async (customer) => requests.filter((r) => r.customer_id === customer && open(r)),
    request: async (customer_id, product_id, variant_id) => {
      if (
        requests.some(
          (r) => r.customer_id === customer_id && r.variant_id === variant_id && open(r),
        )
      )
        return;
      requests.push({
        id: `rreq_${requests.length}`,
        customer_id,
        product_id,
        variant_id,
        created_at: new Date(),
      });
    },
    cancel: async (customer, variant) => {
      const row = requests.find(
        (r) => r.customer_id === customer && r.variant_id === variant && open(r),
      );
      if (row) row.canceled_at = new Date();
    },
    pendingRequests: async () => requests.filter(open),
    everyRequest: async () => requests,
    markNotified: async (id) => void (requests.find((r) => r.id === id).notified_at = new Date()),
  };
  const scope = {
    resolve(name) {
      if (name === "locking") return { execute: (_, fn) => fn() };
      if (name === "logger") return { warn: () => {} };
      if (name === "agestylesRestockAlerts") return service;
      if (name === "agestylesInventoryMovements")
        return {
          listInventoryMovements: async ({ inventory_item_id }) =>
            movements.filter((row) => inventory_item_id.includes(row.inventory_item_id)),
        };
      if (name === "agestylesNotifications")
        return { notify: async (input) => void sent.push(input) };
      return {
        graph: async ({ entity, filters }) => ({
          data: (entity === "offer" ? offers : products).filter((row) =>
            Object.entries(filters).every(([field, value]) => [value].flat().includes(row[field])),
          ),
        }),
      };
    },
  };
  return { scope, products, sent, requests, service, offers, movements };
}

test("a product with the alert off does not accept requests", async () => {
  const { scope } = world();
  const ask = () => requestResponse(scope, "cus_ana", { product_id: SHIRT, variant_id: M });
  await setWatchedResponse(scope, OWN, "mem_1", { product_id: SHIRT, enabled: false });
  await assert.rejects(ask, /no ofrece avisos/);
  await setWatchedResponse(scope, OWN, "mem_1", { product_id: SHIRT, enabled: true });
  assert.deepEqual((await ask()).requests, [{ product_id: SHIRT, variant_id: M }]);
  assert.equal((await ask()).requests.length, 1);
  await assert.rejects(
    requestResponse(scope, "cus_ana", { product_id: SHIRT, variant_id: ONE }),
    /no ofrece/,
  );
  await assert.rejects(
    setWatchedResponse(scope, OWN, "mem_1", { product_id: "prod_01NOEXISTE", enabled: true }),
    /no encontrado/,
  );
});

test("each customer is told once, and only about the option that came back", async () => {
  const { scope, sent, products } = world();
  for (const id of [SHIRT, HAT])
    await setWatchedResponse(scope, OWN, null, { product_id: id, enabled: true });
  await requestResponse(scope, "cus_ana", { product_id: SHIRT, variant_id: S });
  await requestResponse(scope, "cus_luis", { product_id: SHIRT, variant_id: M });
  await requestResponse(scope, "cus_eva", { product_id: SHIRT, variant_id: M });
  await cancelResponse(scope, "cus_eva", M);
  await requestResponse(scope, "cus_luis", { product_id: HAT, variant_id: ONE });
  assert.equal(await notifyRestocked(scope, new Set()), 0);
  products[1].status = "draft";
  assert.equal(await notifyRestocked(scope, new Set([M, ONE])), 1);
  assert.equal(await notifyRestocked(scope, new Set([M, ONE])), 0);
  assert.deepEqual(
    sent.map((s) => [s.event_code, s.recipient_id, s.params.option]),
    [["product_back_in_stock", "cus_luis", "M"]],
  );
  // It can be asked again after it sells out once more.
  assert.equal(
    (await requestResponse(scope, "cus_luis", { product_id: SHIRT, variant_id: M })).requests
      .length,
    2,
  );
});

test("a store sees what is sold out and how much it is wanted", async () => {
  const { scope } = world();
  assert.deepEqual((await demandResponse(scope, OWN, new Set([S, M, ONE]))).products, []);
  const partial = await demandResponse(scope, OWN, new Set([S, ONE]));
  assert.deepEqual(
    partial.products.map((row) => [row.id, row.sold_out, row.sold_out_options]),
    [[SHIRT, false, ["M"]]],
  );
  assert.deepEqual((await demandResponse(scope, OTHER, new Set([S]))).products, []);
  await setWatchedResponse(scope, OWN, null, { product_id: HAT, enabled: true });
  for (const customer of ["cus_ana", "cus_luis"])
    await requestResponse(scope, customer, { product_id: HAT, variant_id: ONE });
  const { products } = await demandResponse(scope, OWN, new Set());
  assert.deepEqual(
    products.map((p) => [p.title, p.sold_out, p.enabled, p.waiting]),
    [
      ["Sombrero", true, true, 2],
      ["Camisa", true, true, 0],
    ],
  );
});

test("each store manages only its own products", async () => {
  const { scope } = world();
  await assert.rejects(
    setWatchedResponse(scope, OTHER, null, { product_id: HAT, enabled: true }),
    /no encontrado/,
  );
  for (const seller of [OWN, OTHER])
    await setWatchedResponse(scope, seller, null, { product_id: SHIRT, enabled: true });
  await requestResponse(scope, "cus_ana", { product_id: SHIRT, variant_id: M });
  await requestResponse(scope, "cus_luis", { product_id: SHIRT, variant_id: S });
  const seen = async (seller) =>
    (await demandResponse(scope, seller, new Set())).products.map((p) => [p.title, p.waiting]);
  assert.deepEqual(await seen(OWN), [
    ["Camisa", 2],
    ["Sombrero", 0],
  ]);
  assert.deepEqual(await seen(OTHER), [["Camisa", 1]]);
  assert.deepEqual(await seen("sel_nueva"), []);
  // One store turning it off does not hide what the other one keeps.
  await setWatchedResponse(scope, OTHER, null, { product_id: SHIRT, enabled: false });
  const { products } = await demandResponse(scope, OWN, new Set());
  assert.equal(products.find((p) => p.title === "Camisa").enabled, true);
});

test("sold-out products go last in the catalog, whatever the order", () => {
  const card = (id, price, extra = {}) => ({
    id,
    title: id,
    price,
    categories: [],
    colors: [],
    sizes: [],
    sellers: [],
    brand: null,
    created_at: null,
    ...extra,
  });
  const cards = [card("a", 1, { sold_out: true }), card("b", 9), card("c", 5)];
  const ids = (sort) =>
    queryCatalog(cards, { sort, offset: 0, limit: 10 }, ["a"]).products.map((c) => c.id);
  assert.deepEqual(ids("price_asc"), ["c", "b", "a"]);
  assert.equal(ids("featured").at(-1), "a");
});

test("the catalog can be sorted by name in both directions", () => {
  const card = (title) => ({
    id: title,
    title,
    price: 1,
    categories: [],
    colors: [],
    sizes: [],
    sellers: [],
    brand: null,
    created_at: null,
  });
  const cards = ["Zapato", "Árbol", "Cable 10", "Cable 2"].map(card);
  const titles = (raw) =>
    queryCatalog(cards, parseCatalogQuery({ sort: raw })).products.map((c) => c.title);
  assert.deepEqual(titles("name_asc"), ["Árbol", "Cable 2", "Cable 10", "Zapato"]);
  assert.deepEqual(titles("name_desc"), ["Zapato", "Cable 10", "Cable 2", "Árbol"]);
  assert.equal(parseCatalogQuery({ sort: "otra" }).sort, "featured");
});

test("a shop opting into alerts only covers the sizes it actually sells", async () => {
  const { scope, offers } = world();
  await setWatchedResponse(scope, OWN, null, { product_id: SHIRT, enabled: false });
  await setWatchedResponse(scope, OTHER, null, { product_id: SHIRT, enabled: true });
  assert.deepEqual((await watchedResponse(scope, SHIRT)).variant_ids, [S]);
  await assert.rejects(
    requestResponse(scope, "cus_ana", { product_id: SHIRT, variant_id: M }),
    /no ofrece/,
  );
  offers.pop();
  assert.equal((await watchedResponse(scope, SHIRT)).enabled, false);
});

test("a failure and a cancellation during a batch do not block later customers", async () => {
  const { scope, sent, service, requests } = world();
  await setWatchedResponse(scope, OWN, null, { product_id: SHIRT, enabled: true });
  for (const customer of ["first", "canceled", "last"])
    await requestResponse(scope, customer, { product_id: SHIRT, variant_id: S });
  const pending = service.pendingRequests;
  service.pendingRequests = async () => {
    const rows = await pending();
    await cancelResponse(scope, "canceled", S);
    return rows;
  };
  const resolve = scope.resolve;
  scope.resolve = (name) =>
    name === "agestylesNotifications"
      ? {
          notify: async (input) => {
            if (input.recipient_id === "first") throw new Error("temporary");
            sent.push(input);
          },
        }
      : resolve(name);
  assert.equal(await notifyRestocked(scope, new Set([S])), 1);
  assert.deepEqual(
    sent.map((row) => row.recipient_id),
    ["last"],
  );
  assert.equal(requests[0].notified_at, undefined);
  scope.resolve = resolve;
  assert.equal(await notifyRestocked(scope, new Set([S])), 1);
  assert.deepEqual(
    sent.map((row) => row.recipient_id),
    ["last", "first"],
  );
});

test("the alert is on for several sizes or units, and off for a single piece", async () => {
  const { scope, movements } = world();
  const status = (id) => watchedResponse(scope, id);
  assert.deepEqual((await status(SHIRT)).variant_ids, [S, M]);
  assert.equal((await status(HAT)).enabled, false);
  movements.push({ inventory_item_id: "i_hat" });
  assert.equal((await status(HAT)).enabled, true, "it once had more than one unit");
  // The default offers the alert but does not keep the product in the lists.
  const [shirt] = (await demandResponse(scope, OWN, new Set())).products;
  assert.deepEqual([shirt.enabled, shirt.shown], [true, false]);
  assert.deepEqual(
    await setWatchedResponse(scope, OWN, null, { product_id: HAT, enabled: true, shown: false }),
    { product_id: HAT, enabled: true, shown: false },
  );
});
