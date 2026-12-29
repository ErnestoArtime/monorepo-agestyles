import assert from "node:assert/strict";
import { test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

process.env.JWT_SECRET = "secreto-de-prueba";
process.env.AGESTYLES_STORE_WEB_URL = "https://tienda.example/";
process.env.RESEND_API_KEY = "x";
process.env.RESEND_FROM_EMAIL = "hola@tienda.example";
const { guestPurchaseText, guestToken, guestTokenEmail, GUEST_LINK_MS } =
  await import("../src/lib/guest-orders-rules.ts");
const { buyerMayCancel } = await import("../src/lib/buyer-order-rules.ts");
const { claimGuestOrders, emailGuestPurchase, sendGuestOrdersLink } =
  await import("../src/lib/guest-orders.ts");

const SECRET = process.env.JWT_SECRET;

/** Ana has an account; the same mailbox bought twice without one, and somebody else once. */
function shop() {
  const customers = [
    { id: "cus_ana", email: "ana@example.test", has_account: true },
    { id: "cus_guest", email: "ana@example.test", has_account: false },
    { id: "cus_luis", email: "luis@example.test", has_account: true },
    { id: "cus_other", email: "otro@example.test", has_account: false },
  ];
  const order = (id, customer_id, seller = "sel_1") => ({
    id,
    customer_id,
    display_id: Number(id.slice(6)),
    total: 10,
    currency_code: "usd",
    seller: { id: seller, name: "Bodega", metadata: { whatsapp_phone: "+5351234567" } },
  });
  const orders = [
    order("order_1", "cus_guest"),
    order("order_2", "cus_guest", "sel_2"),
    order("order_3", "cus_other"),
  ];
  const groups = [
    { id: "og_1", cart_id: "cart_1", customer_id: "cus_guest", orders: orders.slice(0, 2) },
    { id: "og_2", cart_id: "cart_2", customer_id: "cus_other", orders: orders.slice(2) },
  ];
  const tables = { customer: customers, order: orders, order_group: groups };
  const sent = [];
  const links = [];
  const carts = [];
  const matches = (row, filters) =>
    Object.entries(filters).every(([key, value]) =>
      Array.isArray(value) ? value.includes(row[key]) : row[key] === value,
    );
  const services = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }) => ({
        data: tables[entity].filter((row) => matches(row, filters)).map((row) => ({ ...row })),
      }),
    },
    [ContainerRegistrationKeys.LINK]: { create: async (rows) => links.push(...rows) },
    [Modules.LOCKING]: { execute: (_key, run) => run() },
    [Modules.NOTIFICATION]: {
      listNotifications: async ({ to, template }) =>
        sent.filter((mail) => mail.to === to && mail.template === template),
      createNotifications: async (mail) => void sent.push(mail),
    },
    [Modules.CART]: { updateCarts: async (rows) => carts.push(...rows) },
    [Modules.ORDER]: {
      updateOrders: async (rows) =>
        rows.forEach((row) =>
          Object.assign(
            orders.find(({ id }) => id === row.id),
            row,
          ),
        ),
    },
    seller: {
      updateOrderGroups: async (rows) =>
        rows.forEach((row) =>
          Object.assign(
            groups.find(({ id }) => id === row.id),
            row,
          ),
        ),
    },
  };
  return { scope: { resolve: (key) => services[key] }, orders, groups, sent, links, carts };
}

test("el enlace solo vale para su correo, sin cambios y a tiempo", () => {
  const token = guestToken(" Ana@Example.test ", SECRET, 1000);
  assert.equal(guestTokenEmail(token, SECRET, 2000), "ana@example.test");
  assert.equal(guestTokenEmail(token, "otro", 2000), null);
  assert.equal(guestTokenEmail(token, SECRET, 1000 + GUEST_LINK_MS), null);
  const forged = Buffer.from(JSON.stringify(["luis@example.test", 9e15])).toString("base64url");
  assert.equal(guestTokenEmail(`${forged}.${token.split(".")[1]}`, SECRET, 2000), null);
  for (const bad of [undefined, "", "a", "a.b", "a.b.c", {}])
    assert.equal(guestTokenEmail(bad, SECRET), null);
});

test("vincula los pedidos de invitado con la sesión y el enlace, una sola vez", async () => {
  const { scope, orders, groups, links, carts } = shop();
  const token = guestToken("ana@example.test", SECRET);
  assert.equal(await claimGuestOrders(scope, "cus_ana", token), 1);
  assert.deepEqual(
    orders.map(({ customer_id }) => customer_id),
    ["cus_ana", "cus_ana", "cus_other"],
  );
  assert.deepEqual(
    groups.map(({ customer_id }) => customer_id),
    ["cus_ana", "cus_other"],
  );
  assert.equal(orders[0].metadata.agestyles_linked.from, "cus_guest");
  assert.equal(links.length, 2);
  assert.deepEqual(carts, [{ id: "cart_1", customer_id: "cus_ana" }]);
  assert.equal(await claimGuestOrders(scope, "cus_ana", token), 0);
});

test("sin sesión, con otra cuenta o sin enlace no se vincula nada", async () => {
  const { scope, orders } = shop();
  const token = guestToken("ana@example.test", SECRET);
  await assert.rejects(claimGuestOrders(scope, undefined, token), /entrar en tu cuenta/);
  await assert.rejects(claimGuestOrders(scope, "cus_guest", token), /entrar en tu cuenta/);
  await assert.rejects(claimGuestOrders(scope, "cus_luis", token), /otro correo/);
  await assert.rejects(claimGuestOrders(scope, "cus_ana", "x.y"), /no es válido/);
  assert.equal(orders[0].customer_id, "cus_guest");
});

test("pedir el enlace no dice si hay pedidos y no llena el buzón", async () => {
  const { scope, sent } = shop();
  assert.equal(await sendGuestOrdersLink(scope, "cus_luis"), undefined);
  assert.equal(sent.length, 0);
  for (let i = 0; i < 5; i += 1) await sendGuestOrdersLink(scope, "cus_ana");
  assert.equal(sent.length, 3);
  assert.equal(sent[0].to, "ana@example.test");
  assert.match(sent[0].content.html, /tienda\.example\/account\/orders#vincular=/);
});

test("el correo de la compra es para quien compró sin cuenta", async () => {
  const { scope, sent, groups } = shop();
  await emailGuestPurchase(scope, "og_1");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].idempotency_key, "guest-purchase:og_1");
  assert.match(sent[0].content.html, /#1 · Bodega · .*WhatsApp \+5351234567/);
  groups[0].customer_id = "cus_ana";
  await emailGuestPurchase(scope, "og_1");
  assert.equal(sent.length, 1);
});

test("el resumen suma las tiendas solo si comparten moneda", () => {
  const order = (display_id, currency_code) => ({ display_id, total: 10, currency_code });
  const total = (orders) => guestPurchaseText(orders).paragraphs.some((p) => p.startsWith("Total"));
  assert.equal(total([order(1, "usd"), order(2, "usd")]), true);
  assert.equal(total([order(1, "usd"), order(2, "eur")]), false);
  assert.equal(total([order(1, "usd")]), false);
});

test("el comprador ve «Cancelar» solo sin comprobante y sin preparar", () => {
  assert.equal(buyerMayCancel({ status: "pending" }, 0), true);
  assert.equal(
    buyerMayCancel({ status: "pending", fulfillments: [{ canceled_at: "x" }] }, 0),
    true,
  );
  assert.equal(buyerMayCancel({ status: "pending" }, 1), false);
  assert.equal(buyerMayCancel({ status: "pending", fulfillments: [{}] }, 0), false);
  assert.equal(buyerMayCancel({ status: "canceled" }, 0), false);
});
