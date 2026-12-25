import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** Loads the service worker in a bare context, as its tests need only its pure rules. */
const sandbox: Record<string, any> = {
  module: { exports: {} },
  self: { location: { origin: "https://catalogo.test" }, addEventListener() {} },
  URL,
  Headers,
  Response,
};
vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), sandbox);
const sw = sandbox.module.exports;

const request = (
  path: string,
  init: { method?: string; accept?: string; mode?: string; destination?: string } = {},
) => {
  const url = new URL(path, "https://catalogo.test");
  return [
    {
      method: init.method ?? "GET",
      mode: init.mode ?? "cors",
      destination: init.destination ?? "",
      headers: new Headers(init.accept ? { accept: init.accept } : {}),
    },
    url,
  ] as const;
};
const classify = (path: string, init?: Parameters<typeof request>[1]) =>
  sw.classify(...request(path, init));

test("catalogue pages are saved, other navigations are not", () => {
  assert.equal(classify("/", { mode: "navigate" }), "page");
  assert.equal(classify("/tiendas/la-casita", { mode: "navigate" }), "page");
  assert.equal(classify("/productos/camiseta-basica", { mode: "navigate" }), "page");
  assert.equal(classify("/tiendas/la-casita", { accept: "text/html" }), "page");
  assert.equal(classify("/sin-conexion", { mode: "navigate" }), "page");
  assert.equal(classify("/privacidad", { mode: "navigate" }), "navigation");
  assert.equal(classify("/tiendas/a/b", { mode: "navigate" }), "navigation");
});

test("API calls, carts and writes are never touched", () => {
  assert.equal(classify("/api/quick-view/x"), null);
  assert.equal(classify("/healthz"), null);
  assert.equal(classify("/tiendas/la-casita", { method: "POST", mode: "navigate" }), null);
  // Next.js client navigation asks for components, not HTML.
  assert.equal(classify("/tiendas/la-casita?_rsc=1", { accept: "text/x-component" }), null);
});

test("static files and images have their own rules", () => {
  assert.equal(classify("/_next/static/chunks/a.js", { destination: "script" }), "static");
  assert.equal(classify("https://fonts.gstatic.com/x.woff2", { destination: "font" }), "static");
  assert.equal(classify("https://media.test/p.jpg", { destination: "image" }), "image");
  assert.equal(classify("https://otro.test/", { mode: "navigate" }), null);
});

test("the key ignores Next.js internals and the hash", () => {
  assert.equal(sw.pageKey("https://catalogo.test/tiendas/x?_rsc=abc#catalogo"), "/tiendas/x");
  assert.equal(sw.pageKey("https://catalogo.test/?page=2&_rsc=1"), "/?page=2");
});

test("a saved copy expires after 14 days", () => {
  const now = Date.now();
  assert.equal(sw.isExpired(now - 1000, now), false);
  assert.equal(sw.isExpired(now - sw.MAX_AGE_MS - 1, now), true);
  assert.equal(sw.isExpired(Number.NaN, now), true);
});

test("a photo is the same one in any of its sizes", () => {
  const own = "https://media.test/agestyles-product-media/1-foto";
  assert.equal(sw.photoKey(`${own}__w400.webp`), sw.photoKey(`${own}__w800.webp`));
  assert.equal(sw.photoKey(`${own}.jpg`), sw.photoKey(`${own}__w800.webp`));
  assert.notEqual(sw.photoKey(`${own}.jpg`), sw.photoKey(`${own}-2.jpg`));
  const resized = (width: number) =>
    `/_next/image?url=${encodeURIComponent("https://viejo.test/a.jpg")}&w=${width}&q=75`;
  assert.equal(sw.photoKey(resized(400)), sw.photoKey(resized(800)));
  assert.equal(sw.photoKey(resized(400)), sw.photoKey("https://viejo.test/a.jpg"));
});
