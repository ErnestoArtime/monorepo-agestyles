import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      context.parentURL?.includes("/commerce-api/src/") && specifier.startsWith("./")
        ? `${specifier}.ts`
        : specifier,
      context,
    ),
});
const { parseCustomerEdit, parseSaleCustomer } =
  await import("../src/lib/store-customers-rules.ts");
const { customersToCsv, isBuyerKey, parseListQuery, parseNewCustomer, parseNote, phoneKey } =
  await import("../src/lib/store-customers-rules.ts");
const { requireOrders } = await import("../src/lib/store-customers.ts");

test("a phone is the same buyer however it was written", () => {
  for (const written of [
    "51234567",
    "5123 4567",
    "+53 5123-4567",
    "(53) 51234567",
    "0053 51234567",
  ])
    assert.equal(phoneKey(written), "5351234567");
  assert.equal(phoneKey("+1 305 555 0199"), "13055550199");
  for (const odd of ["", "1234567", "1".repeat(16), null, undefined, 51234567])
    assert.equal(phoneKey(odd), null);
  assert.ok(isBuyerKey("5351234567") && isBuyerKey("cus_01ABC"));
  assert.ok(!isBuyerKey("cus_") && !isBuyerKey("51' or 1=1") && !isBuyerKey(undefined));
});

test("somebody added by hand needs a name and a real phone", () => {
  assert.deepEqual(parseNewCustomer({ name: "  Ana   Pérez ", phone: "5123 4567", note: " M " }), {
    name: "Ana Pérez",
    key: "5351234567",
    note: "M",
  });
  assert.throws(() => parseNewCustomer({ phone: "51234567" }), /nombre/);
  assert.throws(() => parseNewCustomer({ name: "Ana", phone: "123" }), /teléfono/);
  assert.throws(() => parseNewCustomer({ name: "Ana", phone: "ana 51234567" }), /teléfono/);
  assert.throws(() => parseNewCustomer({ name: "A".repeat(81), phone: "51234567" }), /80/);
  assert.throws(() => parseNote("x".repeat(501)), /500/);
  assert.equal(parseNote("   "), null);
});

test("what is not sent of a customer stays, and a sale takes one of the list or a new one", () => {
  const rosa = { name: "rosa", key: "5351234567" };
  assert.deepEqual(parseCustomerEdit({ name: "Rosa" }, rosa), { name: "Rosa", key: rosa.key });
  assert.deepEqual(parseCustomerEdit({ phone: "52222222" }, rosa), {
    name: "rosa",
    key: "5352222222",
  });
  assert.throws(() => parseCustomerEdit({ name: " " }, rosa), /nombre/);
  assert.equal(parseSaleCustomer(undefined), null);
  assert.deepEqual(parseSaleCustomer({ key: "cus_1", name: "x" }), { key: "cus_1" });
  assert.deepEqual(parseSaleCustomer({ name: "Ana", phone: "51234567" }), {
    key: "5351234567",
    name: "Ana",
  });
  assert.throws(() => parseSaleCustomer({}), /nombre/);
});

test("the search ignores accents and only looks at phones when it is one", () => {
  assert.deepEqual(parseListQuery({ q: " Pérez ", sort: "spent", offset: "25" }), {
    q: "perez",
    digits: "",
    sort: "spent",
    offset: 25,
  });
  assert.equal(parseListQuery({ q: "5123 45" }).digits, "512345");
  assert.equal(parseListQuery({ q: "talla 384" }).digits, "");
  assert.deepEqual(parseListQuery({ sort: "; drop", offset: "-1" }), {
    q: "",
    digits: "",
    sort: "last",
    offset: 0,
  });
});

test("the export neutralises formulas and quotes the notes", () => {
  const csv = customersToCsv([
    {
      key: "5351234567",
      name: "=HYPERLINK(1)",
      phone: "+5351234567",
      orders: 2,
      spent: 41.5,
      currency_code: "usd",
      last_order_at: "2026-12-28T10:00:00.000Z",
      note: 'talla "M"; llamar',
    },
  ]);
  assert.equal(
    csv.split("\r\n")[1],
    `'=HYPERLINK(1);5351234567;2;41.50;USD;2026-12-28;"talla ""M""; llamar"`,
  );
});

test("seeing needs the orders right and writing needs to manage them", () => {
  const req = (orders, extra = {}) => ({
    seller_context: { seller_id: "sel_1" },
    auth_context: { actor_id: "mem_1" },
    permissions_enforced: true,
    permissions: { orders },
    ...extra,
  });
  assert.equal(requireOrders(req("view"), "view"), "sel_1");
  assert.equal(requireOrders(req("edit"), "edit"), "sel_1");
  assert.throws(() => requireOrders(req("view"), "edit"), /no permite cambiar/);
  assert.throws(() => requireOrders(req(undefined), "view"), /no permite ver/);
  assert.throws(() => requireOrders(req("manage", { permissions_enforced: false }), "view"));
  assert.throws(() => requireOrders(req("manage", { seller_context: undefined }), "view"));
});
