import assert from "node:assert/strict";
import {
  SalesModeError,
  buildCatalogOrderMessage,
  buildCatalogOrderUrl,
  parseSalesModeInput,
  readSalesMode,
  storeShareUrl,
} from "../src/sales-mode.ts";

/** Run with `node test/sales-mode.test.ts` (Node 24 strips the types). */

assert.equal(readSalesMode(undefined), "marketplace");
assert.equal(readSalesMode({ mode: "catalog_whatsapp" }), "catalog_whatsapp");
assert.equal(readSalesMode({ mode: "otro" }), "marketplace", "unknown values fall back");

assert.equal(parseSalesModeInput({ mode: "marketplace" }, null), "marketplace");
assert.equal(
  parseSalesModeInput({ mode: "catalog_whatsapp" }, "+53 5 123 4567"),
  "catalog_whatsapp",
);
assert.throws(
  () => parseSalesModeInput({ mode: "catalog_whatsapp" }, ""),
  (error: unknown) => error instanceof SalesModeError && /número/.test(error.message),
  "WhatsApp mode needs a number",
);
assert.throws(() => parseSalesModeInput({ mode: "x" }, "+5351234567"), SalesModeError);
assert.throws(() => parseSalesModeInput(null, "+5351234567"), SalesModeError);

assert.equal(
  storeShareUrl("https://catalogo.eav-labs.com/", "moda-malecon"),
  "https://catalogo.eav-labs.com/tiendas/moda-malecon",
);
assert.equal(storeShareUrl("https://x.cu", "../etc"), null, "no path tricks");
assert.equal(storeShareUrl("https://x.cu", null), null);

const order = {
  phone: "+53 5 123 4567",
  storeName: "Moda Malecón",
  productTitle: "Camisa de lino",
  variant: "M / Azul",
  quantity: 2,
  unitPrice: 15,
  currencyCode: "usd",
  productUrl: "https://catalogo.eav-labs.com/productos/camisa",
};
const message = buildCatalogOrderMessage(order);
assert.match(message, /Moda Malecón/);
assert.match(message, /Camisa de lino/);
assert.match(message, /Variante: M \/ Azul/);
assert.match(message, /Cantidad: 2/);
assert.match(message, /https:\/\/catalogo\.eav-labs\.com\/productos\/camisa/);
const url = buildCatalogOrderUrl(order);
assert.ok(url?.startsWith("https://wa.me/5351234567?text="));
assert.equal(buildCatalogOrderUrl({ ...order, phone: "abc" }), null, "no valid number, no link");
assert.equal(buildCatalogOrderUrl({ ...order, quantity: 0 }), null);
assert.doesNotMatch(buildCatalogOrderMessage({ ...order, variant: "Default" }), /Variante/);

console.log("sales-mode: ok");
