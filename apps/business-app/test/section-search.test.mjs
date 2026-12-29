import assert from "node:assert/strict";
import { test } from "node:test";
import { findSections } from "../lib/section-search.ts";

const section = (label, href) => ({ label, href, icon: "store" });
const menu = [
  section("Pedidos", "/(tabs)/orders"),
  section("Información de la tienda", "/store-info"),
  section("Entrega y recogida", "/store-delivery"),
  section("Cómo te pagan", "/store-payment"),
  section("Notificaciones", "/notifications"),
  section("Preferencias de avisos", "/notification-preferences"),
];
const first = (query) => findSections(menu, query)[0]?.href;

test("a setting is found by what people call it, with or without accents", () => {
  assert.equal(first("horario"), "/store-info");
  assert.equal(first("WhatsApp"), "/store-info");
  assert.equal(first("domicilio"), "/store-delivery");
  assert.equal(first("cambiar la contraseña"), "/my-account");
  assert.equal(first("contrasena"), "/my-account");
  assert.equal(first("tarjeta"), "/store-payment");
  assert.equal(first("tema oscuro"), "/settings");
  assert.equal(first("entre"), "/store-delivery", "while it is being written");
});

test("the section named so goes first, and each one once", () => {
  assert.deepEqual(
    findSections(menu, "avisos").map(({ href }) => href),
    ["/notification-preferences", "/notifications"],
  );
  assert.equal(findSections([...menu, ...menu], "pedidos").length, 1);
});

test("what is not a section, or is not in this person's menu, is left for the products", () => {
  for (const query of ["", " ", "h", "camisa azul", "horario camisa"])
    assert.deepEqual(findSections(menu, query), [], query);
  assert.deepEqual(findSections([], "tarjeta"), []);
});
