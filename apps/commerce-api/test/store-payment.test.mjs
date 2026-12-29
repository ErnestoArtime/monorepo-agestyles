import assert from "node:assert/strict";
import { test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const { mayReadReceipt, parseStorePayment } = await import("../src/lib/store-payment-rules.ts");
const { paymentForCart, paymentForOrder, writeStorePayment } =
  await import("../src/lib/store-payment.ts");
const { managedStore } = await import("../src/lib/store-manager.ts");

const account = {
  holder: "Ana  Pérez Gómez",
  number: "9205 1299-7000 1234",
  currency: "CUP",
  phone: "+53 5249 7039",
};
const clean = {
  holder: "Ana Pérez Gómez",
  number: "9205129970001234",
  currency: "CUP",
  phone: "+5352497039",
};
const CART = "cart_01MB18E0FR7BTW2TQYS80WT923";

/** A store with an owner and its administration, one buyer with account and one without. */
function shop(extra = {}) {
  const rows = [];
  const notices = [];
  const tables = {
    seller: [{ id: "sel_1", name: "Bodega" }],
    member: [{ first_name: "Luis", last_name: null }],
    order: [
      { id: "order_1", status: "pending", customer_id: "cus_ana", seller: { id: "sel_1" } },
      { id: "order_2", status: "canceled", customer_id: "cus_ana", seller: { id: "sel_1" } },
    ],
    order_group: [
      {
        id: "og_1",
        cart_id: CART,
        customer_id: "cus_guest",
        created_at: new Date(),
        orders: [{ id: "order_9", status: "pending", seller: { id: "sel_1" } }],
      },
    ],
    customer: [
      { id: "cus_guest", has_account: false },
      { id: "cus_ana", has_account: true },
    ],
    ...extra,
  };
  const services = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters = {} }) => ({
        data: tables[entity].filter((row) =>
          Object.entries(filters).every(
            ([key, value]) => row[key] === undefined || row[key] === value,
          ),
        ),
      }),
    },
    [Modules.LOCKING]: { execute: (_key, run) => run() },
    agestylesStorePayment: {
      listStorePayments: async ({ seller_id }, { take }) =>
        rows
          .filter((row) => row.seller_id === seller_id)
          .toReversed()
          .slice(0, take),
      createStorePayments: async (data) => {
        rows.push({ id: `spay_${rows.length}`, created_at: new Date(), ...data });
        return rows.at(-1);
      },
    },
    seller: {
      listSellerMembers: async (filters) =>
        [
          { member_id: "mem_owner", seller_id: "sel_1", is_owner: true, role_id: null },
          {
            member_id: "mem_admin",
            seller_id: "sel_1",
            is_owner: false,
            role_id: "role_seller_administration",
          },
          {
            member_id: "mem_orders",
            seller_id: "sel_1",
            is_owner: false,
            role_id: "role_seller_order_management",
          },
        ].filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value)),
    },
    [Modules.AUTH]: { listAuthIdentities: async () => [] },
    agestylesNotifications: { notify: async (notice) => notices.push(notice) },
  };
  return {
    rows,
    notices,
    scope: {
      resolve: (name) => {
        if (!services[name]) throw new Error(`Unexpected ${name}`);
        return services[name];
      },
    },
  };
}
const luis = { type: "member", id: "mem_admin" };

test("cash and up to three accounts, checked and never repeating the number", () => {
  assert.deepEqual(parseStorePayment({ accepts_cash: true, accounts: [account] }), {
    accepts_cash: true,
    accounts: [clean],
  });
  assert.deepEqual(parseStorePayment({ accepts_cash: false, accounts: [] }).accounts, []);
  const wrong = [
    { ...account, holder: "A" },
    { ...account, number: "1234" },
    { ...account, number: "9205x29970001234" },
    { ...account, currency: "BTC" },
    { ...account, phone: "llámame" },
  ];
  for (const bad of wrong)
    assert.throws(
      () => parseStorePayment({ accepts_cash: true, accounts: [bad] }),
      (error) => error.type === "invalid_data" && !/9205/.test(error.message),
    );
  assert.throws(() => parseStorePayment({ accounts: [] }), /efectivo/);
  assert.throws(() => parseStorePayment({ accepts_cash: true }), /cuentas/);
  assert.throws(
    () => parseStorePayment({ accepts_cash: true, accounts: Array(4).fill(account) }),
    /hasta 3/,
  );
  assert.throws(
    () => parseStorePayment({ accepts_cash: true, accounts: [account, account] }),
    /dos veces/,
  );
});

test("each change stays written and tells the owner; repeating it does neither", async () => {
  const { scope, rows, notices } = shop();
  const body = { accepts_cash: true, accounts: [account] };
  const saved = await writeStorePayment(scope, "sel_1", luis, body);
  assert.deepEqual(saved.accounts, [clean]);
  assert.equal(saved.changes[0].by, "Luis");
  await writeStorePayment(scope, "sel_1", luis, body);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    notices.map(({ recipient_id }) => recipient_id),
    ["mem_owner"],
  );
  assert.doesNotMatch(JSON.stringify(notices), /9205|Ana Pérez/);

  await writeStorePayment(
    scope,
    "sel_1",
    { type: "user", id: "user_1" },
    { ...body, accounts: [] },
  );
  assert.equal(rows.length, 2, "the previous accounts stay as a trail");
  assert.deepEqual(rows[0].accounts, [clean]);
  assert.equal(notices.length, 2);
});

test("only who runs the store changes or reads them", async () => {
  const { scope } = shop();
  const request = (actor_id, seller_id = "sel_1", actor_type = "member") => ({
    scope,
    auth_context: { actor_id, actor_type },
    seller_context: seller_id ? { seller_id } : undefined,
  });
  assert.equal((await managedStore(request("mem_owner"))).memberId, "mem_owner");
  assert.equal((await managedStore(request("mem_admin"))).sellerId, "sel_1");
  for (const other of ["mem_orders", "mem_stranger"])
    await assert.rejects(managedStore(request(other)), { type: "forbidden" });
  await assert.rejects(managedStore(request("mem_owner", "sel_2")), { type: "forbidden" });
  await assert.rejects(managedStore(request("mem_owner", null)), { type: "unauthorized" });
  await assert.rejects(managedStore(request("mem_owner", "sel_1", "customer")), {
    type: "unauthorized",
  });
});

test("a buyer sees them only in an order of their own that can still be paid", async () => {
  const { scope } = shop();
  assert.equal(await paymentForOrder(scope, "order_1", "cus_ana"), null, "nothing set yet");
  await writeStorePayment(scope, "sel_1", luis, { accepts_cash: false, accounts: [account] });
  assert.deepEqual((await paymentForOrder(scope, "order_1", "cus_ana")).accounts, [clean]);
  assert.equal(await paymentForOrder(scope, "order_2", "cus_ana"), null, "cancelled");
  for (const [order, buyer] of [
    ["order_1", "cus_other"],
    ["order_1", undefined],
    ["order_404", "cus_ana"],
  ])
    await assert.rejects(paymentForOrder(scope, order, buyer), { type: "not_found" });
});

test("a guest sees them with the cart just bought; an account needs its session", async () => {
  const { scope } = shop();
  await writeStorePayment(scope, "sel_1", luis, { accepts_cash: true, accounts: [] });
  const [payment] = await paymentForCart(scope, CART);
  assert.deepEqual([payment.order_id, payment.accepts_cash], ["order_9", true]);
  for (const cart of [undefined, "cart_1", { cart_id: CART }, "cart_01MB18E0FR7BTW2TQYS80WT999"])
    await assert.rejects(paymentForCart(scope, cart), { type: "not_found" });

  const now = new Date("2026-12-30T12:00:00Z");
  const guest = { created_at: "2026-12-30T10:00:00Z", customer_id: "c", registered: false };
  assert.equal(mayReadReceipt(guest, undefined, now), true);
  const old = { ...guest, created_at: "2026-12-29T11:00:00Z" };
  assert.equal(mayReadReceipt(old, undefined, now), false);
  const account_ = { ...guest, registered: true };
  assert.equal(mayReadReceipt(account_, undefined, now), false);
  assert.equal(mayReadReceipt(account_, "other", now), false);
  assert.equal(mayReadReceipt(account_, "c", now), true);
});
