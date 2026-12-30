import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createLinks } from "./server.mjs";

let calls = 0;
let broken = false;
const answers = {
  "/store/regions": { regions: [{ id: "reg_1", currency_code: "usd" }] },
  "/store/products?handle=camisa": {
    products: [
      {
        id: "prod_1",
        title: 'Camisa "A" </script><b>',
        description: "Lino\n fino",
        thumbnail: "https://api.test/a.jpg",
      },
    ],
  },
  "/store/products?id=prod_1": { products: [{ id: "prod_1", title: "Camisa" }] },
  "/store/products": { products: [] },
  "/store/offers": {
    offers: [
      { in_stock: false, calculated_price: { calculated_amount: 5 } },
      { in_stock: true, calculated_price: { calculated_amount: 15 } },
      { in_stock: true, calculated_price: { calculated_amount: 12.5 } },
    ],
  },
  "/store/sellers?handle=la-casita": {
    sellers: [{ id: "sel_1", handle: "la-casita", name: "La Casita & Co" }],
  },
  "/store/agestyles/store-address": null,
  "/store/agestyles/store-address?antes=la-casita-01mb18": { handle: "la-casita" },
  "/store/sellers": { sellers: [{ id: "sel_9", handle: "otra", name: "Otra" }] },
};
const fetcher = async (url) => {
  calls += 1;
  if (broken) throw new Error("sin red");
  const path = url.replace("https://api.test", "");
  const key = Object.keys(answers)
    .filter((k) => path.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return { ok: answers[key] !== null, status: 404, json: async () => answers[key] };
};
const server = http.createServer(
  createLinks({
    api: "https://api.test",
    key: "pk",
    tienda: "https://t.test",
    negocio: "https://n.test",
    fetcher,
  }),
);
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
test.after(() => server.close());
const open = async (path, method = "GET") => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    redirect: "manual",
    method,
  });
  return { status: r.status, to: r.headers.get("location"), body: await r.text() };
};

test("a product link shows title, cheapest price and photo, and leads to Tienda", async () => {
  const { status, body } = await open("/productos/camisa");
  assert.equal(status, 200);
  assert.match(
    body,
    /og:title" content="Camisa &quot;A&quot; &lt;\/script&gt;&lt;b&gt; · 12,50 USD"/,
  );
  assert.match(body, /og:image" content="https:\/\/api\.test\/a\.jpg"/);
  assert.match(body, /url=https:\/\/t\.test\/product\/prod_1\?title=/);
  assert.equal(body.match(/<\/script>/g).length, 1);
  const before = calls;
  await open("/productos/camisa/");
  assert.equal(calls, before);
  assert.match((await open("/productos/prod_1")).body, /t\.test\/product\/prod_1/);
});

test("a store link leads to the store's page", async () => {
  const { body } = await open("/tiendas/la-casita");
  assert.match(body, /t\.test\/\?filtro=tienda&amp;tienda=sel_1&amp;nombre=La\+Casita\+%26\+Co/);
});

test("the other pages forward to their equivalent", async () => {
  const expected = {
    "/": "https://t.test/",
    "/?q=caf%C3%A9": "https://t.test/?q=caf%C3%A9",
    "/tiendas": "https://t.test/stores",
    "/novedades": "https://t.test/?filtro=novedades",
    "/privacidad": "https://t.test/privacidad",
    "/planes": "https://n.test/",
    "/comparar?ids=1": "https://t.test/",
    "/productos/no-existe": "https://t.test/",
    "/tiendas/no-existe": "https://t.test/stores",
    "/productos/%E0%A4%A": "https://t.test/",
    "//evil.test/x": "https://t.test/",
    "/constructor": "https://t.test/",
  };
  for (const [path, to] of Object.entries(expected)) {
    const answer = await open(path);
    assert.deepEqual([answer.status, answer.to], [302, to], path);
  }
  assert.equal((await open("/", "POST")).status, 405);
  assert.match((await open("/sw.js")).body, /unregister/);
});

test("an address the administration changed leads to the store it has now (AG-253)", async () => {
  const answer = await open("/tiendas/la-casita-01mb18");
  assert.equal(answer.status, 200);
  assert.match(answer.body, /tienda=sel_1/);
});

test("without the API a link still reaches Tienda, and the failure is not remembered", async () => {
  broken = true;
  assert.equal((await open("/productos/nuevo")).to, "https://t.test/");
  broken = false;
  assert.equal((await open("/tiendas/la-casita")).status, 200);
});
