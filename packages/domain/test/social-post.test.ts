import assert from "node:assert/strict";
import { buildSocialPost } from "../src/product-copy.ts";

const price = new Intl.NumberFormat("es-ES", { style: "currency", currency: "USD" }).format(25);

assert.equal(
  buildSocialPost({
    title: "  Camiseta   deportiva ",
    description: "Tejido transpirable. Ideal para correr.",
    specifications: { Talla: "M", Color: "Negro", Material: " ", Corte: "Recto", Peso: "200 g" },
    price: { amount: 25, currency_code: "usd" },
    store: "AgeStyles",
    link: "https://catalogo.eav-labs.com/productos/camiseta",
  }),
  [
    "*Camiseta deportiva*",
    "Tejido transpirable.",
    "Talla: M · Color: Negro · Corte: Recto",
    `Precio: ${price}`,
    "Pídelo en AgeStyles: https://catalogo.eav-labs.com/productos/camiseta",
  ].join("\n"),
);

// Without optional data: only name and link, no invented price.
assert.equal(
  buildSocialPost({ title: "Bombillo LED", link: "https://x.test/p" }),
  "*Bombillo LED*\nPídelo aquí: https://x.test/p",
);

assert.match(
  buildSocialPost({
    title: "A",
    price: { amount: 25, currency_code: "USD", from: true },
    link: "l",
  }),
  new RegExp(`\nDesde ${price.replace(/[$]/g, "\\$&")}\n`),
);

// Long sentences are cut to 160 characters.
const long = buildSocialPost({ title: "A", description: "x".repeat(300), link: "l" });
assert.equal(long.split("\n")[1].length, 160);

console.log("social-post ok");
