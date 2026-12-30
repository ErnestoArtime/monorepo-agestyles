import assert from "node:assert/strict";
import { productLink, storeLink } from "../src/share-links.ts";

const at = "https://catalogo.eav-labs.com";
assert.equal(productLink({ id: "prod_1", handle: "camisa-lino" }), `${at}/productos/camisa-lino`);
assert.equal(productLink({ id: "prod_1", handle: null }), `${at}/productos/prod_1`);
assert.equal(productLink({ id: "prod_1", handle: "../etc" }), `${at}/productos/prod_1`);
assert.equal(storeLink("moda-malecon"), `${at}/tiendas/moda-malecon`);
assert.equal(storeLink("../etc"), null, "no path tricks");
assert.equal(storeLink(null), null);

console.log("share-links: ok");
