import assert from "node:assert/strict";
import {
  DEFAULT_QUIET_HOURS,
  EVENTS,
  EVENT_CODES,
  GENERIC_NOTIFICATION,
  MAX_ATTEMPTS,
  NotificationValidationError,
  dedupeKey,
  isQuietHour,
  memberReceives,
  SELLER_ROLES,
  nextAllowedPushTime,
  parseDeviceInput,
  parseWebPushToken,
  quietHoursFromEnv,
  parsePreferencesInput,
  preferencesMatrix,
  eventAllowsEmail,
  renderEmail,
  renderNotification,
  renderMemberInviteEmail,
  renderPasswordResetEmail,
  resolveDeliveryChannels,
  retryDelayMs,
} from "../src/rules.ts";

/** Rule tests for AG-19 notifications. Run with `node test/notifications.test.ts`. */

const invalid = (fn: () => unknown, pattern: RegExp) =>
  assert.throws(
    fn,
    (error: unknown) => error instanceof NotificationValidationError && pattern.test(error.message),
  );

// Texts: every event renders Spanish text and never leaks the code
for (const code of EVENT_CODES) {
  const rendered = renderNotification(code, { store: "Tienda Sol", order_id: "order_1" });
  assert.ok(rendered.title.length > 0 && rendered.body.length > 0, code);
  assert.ok(!rendered.title.includes(code) && !rendered.body.includes(code), code);
}
assert.equal(
  renderNotification("order_dispatched", { store: "Tienda Sol" }).body,
  "Tu pedido de Tienda Sol va en camino.",
);
assert.equal(
  renderNotification("order_dispatched", {}).body,
  "Tu pedido de la tienda va en camino.",
);
// The number tells one order of the buyer from another (AG-304).
assert.equal(
  renderNotification("order_dispatched", { store: "Tienda Sol", number: 23 }).body,
  "Tu pedido #23 de Tienda Sol va en camino.",
);
assert.match(
  renderNotification("order_placed", { numbers: "#9 y #10" }).body,
  /tus pedidos #9 y #10\./,
);
assert.match(renderNotification("order_placed", {}).body, /^Hemos recibido tu pedido\./);
assert.match(renderNotification("payment_rejected", { number: 7 }).body, /de tu pedido #7\./);
assert.deepEqual(renderNotification("order_delivered", { order_id: "order_9" }).target, {
  screen: "order",
  params: { id: "order_9" },
});
// Only the notice of the whole order invites to review it (AG-224).
assert.doesNotMatch(renderNotification("order_delivered", {}).body, /opinión/);
assert.match(renderNotification("order_delivered", { review: 1 }).body, /Deja tu opinión/);
assert.equal(
  renderNotification("seller_review_received", { product: "Camisa", rating: 4 }).body,
  "Un cliente ha valorado «Camisa» con 4 de 5.",
);
assert.equal(
  renderNotification("seller_review_received", { product: null, rating: 5 }).body,
  "Un cliente ha valorado tu tienda con 5 de 5.",
);
assert.equal(
  renderNotification("seller_low_stock", { product: "Camisa", available: 1 }).body,
  "«Camisa» tiene pocas unidades (1 unidad).",
);
assert.equal(
  renderNotification("seller_low_stock", { product: "Camisa", available: 0 }).body,
  "«Camisa» se ha quedado sin unidades.",
);
// Unknown or hostile codes fall back to the generic text
assert.deepEqual(renderNotification("something_new"), GENERIC_NOTIFICATION);
assert.deepEqual(renderNotification("__proto__"), GENERIC_NOTIFICATION);
assert.deepEqual(renderNotification("constructor"), GENERIC_NOTIFICATION);

// Dedupe keys
assert.equal(dedupeKey("order_group.created", "og_1", "cus_1"), "order_group.created:og_1:cus_1");
assert.throws(() => dedupeKey("a", ""), NotificationValidationError);
assert.throws(() => dedupeKey("a", null), NotificationValidationError);
assert.throws(() => dedupeKey(), NotificationValidationError);

// Audiences mirror seller-permissions
const owner = { member_id: "mem_o", role_id: null, is_owner: true };
const admin = { member_id: "mem_a", role_id: "role_seller_administration", is_owner: false };
const support = { member_id: "mem_s", role_id: "role_seller_support", is_owner: false };
const stock = { member_id: "mem_i", role_id: "role_seller_inventory_management", is_owner: false };
const other = { member_id: "mem_x", role_id: "role_seller_accounting", is_owner: false };
assert.deepEqual(
  [owner, admin, support, stock, other].map((m) => memberReceives("orders", m)),
  [true, true, true, false, false],
);
assert.deepEqual(
  [owner, admin, support, stock, other].map((m) => memberReceives("inventory", m)),
  [true, true, false, true, false],
);
assert.deepEqual(
  [owner, admin, support, stock, other].map((m) => memberReceives("managers", m)),
  [true, true, false, false, false],
);
// Who attends orders is the first to know (AG-251); accounting hears only about the money.
const attends = { member_id: "mem_p", role_id: SELLER_ROLES.orders, is_owner: false };
const accounts = { member_id: "mem_c", role_id: SELLER_ROLES.accounting, is_owner: false };
assert.equal(SELLER_ROLES.orders, "role_seller_order_management");
assert.deepEqual(
  [attends, accounts, support, stock].map((m) => memberReceives("orders", m)),
  [true, false, true, false],
);
assert.deepEqual(
  [attends, accounts, support, stock].map((m) => memberReceives("payments", m)),
  [true, true, true, false],
);
assert.equal(EVENTS.seller_order_placed.audience, "orders");
assert.equal(EVENTS.seller_payment_proof.audience, "payments");
assert.equal(memberReceives("member", support, "mem_s"), true);
assert.equal(memberReceives("member", owner, "mem_s"), false);
assert.equal(memberReceives("member", owner, null), false);

// Each notice says which order it is about, and still reads well without the data (AG-251)
const order = { order_id: "order_1", store: "Moda", number: 23, buyer: "Yane", total: 83 };
assert.equal(
  renderNotification("seller_order_placed", { ...order, currency: "usd" }).body,
  "Pedido #23 · Yane · 83,00 USD. Ha entrado en Moda.",
);
assert.equal(
  renderNotification("seller_order_placed", { store: "Moda" }).body,
  "Ha entrado un pedido nuevo en Moda.",
);
assert.match(
  renderNotification("seller_payment_proof", { ...order, total: 83.5, currency: "usd" }).body,
  /#23 · Yane · 83,50 USD\. .*tu cuenta/,
);
assert.match(
  renderNotification("seller_order_canceled", { ...order, reason: "Falta talla" }).body,
  /El pedido #23 .* Motivo: Falta talla$/,
);
// Whole pesos go without cents, and every notice to the buyer says its number (AG-304)
assert.match(
  renderNotification("seller_order_placed", { ...order, total: 16490, currency: "cup" }).body,
  /· 16\.490 CUP\./,
);
for (const code of EVENT_CODES)
  if (/^(order_(?!placed)|payment_)/.test(code))
    assert.match(renderNotification(code, order).body, /pedido #23/, code);
assert.equal(
  renderNotification("order_placed", { numbers: "#23 y #24" }).body,
  "Hemos recibido tus pedidos #23 y #24. Te avisaremos de cada novedad.",
);
assert.match(renderNotification("order_placed", { numbers: "#23" }).body, /tu pedido #23\./);
assert.match(renderNotification("order_placed", {}).body, /^Hemos recibido tu pedido\./);
assert.deepEqual(renderNotification("seller_payment_voided", order).target, {
  screen: "orders",
  params: { id: "order_1" },
});

// Channels and preferences
assert.deepEqual(resolveDeliveryChannels(EVENTS.order_placed, []), ["push"]);
assert.deepEqual(
  resolveDeliveryChannels(EVENTS.order_placed, [
    { group: "orders", channel: "email", enabled: true },
    { group: "orders", channel: "push", enabled: false },
  ]),
  ["email"],
);
assert.deepEqual(
  resolveDeliveryChannels(EVENTS.payment_verified, [
    { group: "orders", channel: "push", enabled: false },
  ]),
  ["push"],
  "preferences are per group",
);
assert.deepEqual(EVENT_CODES.filter(eventAllowsEmail), [
  "order_placed",
  "order_canceled",
  "payment_rejected",
  "seller_store_approved",
  "seller_store_rejected",
  "seller_store_reactivated",
  "seller_owner_changed",
  "seller_payment_details_changed",
  "seller_store_suspended",
]);
assert.deepEqual(
  resolveDeliveryChannels(EVENTS.order_dispatched, [
    { group: "orders", channel: "email", enabled: true },
  ]),
  ["push"],
  "Existing email preferences cannot re-enable a routine order status email",
);
assert.equal(eventAllowsEmail("unknown_event"), false);

const mandatory = { ...EVENTS.order_placed, mandatory: true };
assert.deepEqual(
  resolveDeliveryChannels(mandatory, [{ group: "orders", channel: "push", enabled: false }]),
  ["push", "email"],
);
assert.deepEqual(
  parsePreferencesInput({ preferences: [{ group: "orders", channel: "email", enabled: true }] }),
  [{ group: "orders", channel: "email", enabled: true }],
);
invalid(() => parsePreferencesInput({}), /preferencias/);
invalid(
  () => parsePreferencesInput({ preferences: [{ group: "nope", channel: "push", enabled: true }] }),
  /Grupo/,
);
invalid(
  () =>
    parsePreferencesInput({
      preferences: [{ group: "account", channel: "email", enabled: false }],
    }),
  /cuenta/,
);
invalid(
  () =>
    parsePreferencesInput({ preferences: [{ group: "orders", channel: "sms", enabled: true }] }),
  /Canal/,
);
invalid(
  () =>
    parsePreferencesInput({ preferences: [{ group: "orders", channel: "push", enabled: "yes" }] }),
  /activado/,
);

// Settings matrix per recipient type
const customerMatrix = preferencesMatrix("customer", [
  { group: "orders", channel: "email", enabled: true },
]);
assert.deepEqual(
  [...new Set(customerMatrix.map((row) => row.group))],
  ["orders", "payments", "following"],
);
assert.equal(
  customerMatrix.find((row) => row.group === "orders" && row.channel === "email")?.enabled,
  true,
);
assert.equal(
  customerMatrix.find((row) => row.group === "orders" && row.channel === "push")?.enabled,
  true,
);
assert.equal(
  customerMatrix.find((row) => row.group === "payments" && row.channel === "email")?.enabled,
  false,
);
// AG-70: «following» is push-only, so no email switch is offered; it is on until the customer turns it off
assert.deepEqual(
  customerMatrix.filter((row) => row.group === "following"),
  [{ group: "following", channel: "push", enabled: true }],
);
assert.deepEqual(
  preferencesMatrix("customer", [{ group: "following", channel: "push", enabled: false }]).find(
    (row) => row.group === "following",
  ),
  { group: "following", channel: "push", enabled: false },
);
assert.deepEqual(
  EVENTS.followed_store_new_product.channels,
  ["push"],
  "new-product alerts are push only",
);
assert.deepEqual(
  resolveDeliveryChannels(EVENTS.followed_store_new_product, [
    { group: "following", channel: "push", enabled: false },
  ]),
  [],
  "the customer can turn the group off",
);
assert.deepEqual(resolveDeliveryChannels(EVENTS.followed_store_new_product, []), ["push"]);
assert.equal(eventAllowsEmail("followed_store_new_product"), false);
{
  const rendered = renderNotification("followed_store_new_product", {
    store: "Tienda Sol",
    product: "Lámpara",
    product_id: "prod_1",
  });
  assert.equal(rendered.title, "Producto nuevo de Tienda Sol");
  assert.equal(rendered.body, "«Lámpara» ya está disponible.");
  assert.deepEqual(rendered.target, { screen: "product", params: { id: "prod_1" } });
  assert.equal(
    renderNotification("followed_store_new_product", {}).title,
    "Producto nuevo de una tienda que sigues",
  );
}
// One alert per product and customer, however many times the product is published
assert.equal(
  dedupeKey("followed_store_new_product", "prod_1", "cus_1"),
  "followed_store_new_product:prod_1:cus_1",
);
assert.deepEqual(
  [...new Set(preferencesMatrix("member", []).map((row) => row.group))],
  ["orders", "payments", "inventory", "commissions", "catalog"],
);

// Browser subscriptions (installed web app): only the browsers' own push services.
const subscription = (endpoint: string) =>
  `webpush:${JSON.stringify({ endpoint, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } })}`;
const chrome = subscription("https://fcm.googleapis.com/fcm/send/abc");
assert.equal(parseDeviceInput({ token: chrome, app: "buyer", platform: "web" }).platform, "web");
assert.equal(
  parseWebPushToken(subscription("https://web.push.apple.com/abc"))?.endpoint,
  "https://web.push.apple.com/abc",
);
for (const endpoint of [
  "http://fcm.googleapis.com/x",
  "https://127.0.0.1/x",
  "https://fcm.googleapis.com.evil.example/x",
  "https://fcm.googleapis.com:8443/x",
  "https://user@fcm.googleapis.com/x",
]) {
  assert.equal(parseWebPushToken(subscription(endpoint)), null, endpoint);
}
invalid(() => parseDeviceInput({ token: chrome, app: "buyer", platform: "android" }), /token/);
invalid(
  () =>
    parseDeviceInput({
      token: "ExponentPushToken[abcdEFGH12345]",
      app: "buyer",
      platform: "web",
    }),
  /token/,
);

// Devices
assert.deepEqual(
  parseDeviceInput({
    token: "ExponentPushToken[abcdEFGH12345]",
    app: "buyer",
    platform: "android",
    app_version: " 1.2.3 ",
  }),
  {
    token: "ExponentPushToken[abcdEFGH12345]",
    app: "buyer",
    platform: "android",
    app_version: "1.2.3",
  },
);
invalid(() => parseDeviceInput({ token: "abc", app: "buyer", platform: "ios" }), /token/);
invalid(
  () => parseDeviceInput({ token: "ExpoPushToken[abcdefgh]", app: "admin", platform: "ios" }),
  /Aplicación/,
);
invalid(
  () => parseDeviceInput({ token: "ExpoPushToken[abcdefgh]", app: "buyer", platform: "tv" }),
  /Plataforma/,
);
invalid(
  () =>
    parseDeviceInput({
      token: "ExpoPushToken[abcdefgh]",
      app: "buyer",
      platform: "ios",
      app_version: "x".repeat(33),
    }),
  /versión/,
);

// Retries: 1 min, 5 min, 30 min, 2 h, 12 h, then give up
assert.deepEqual(
  [1, 2, 3, 4].map((attempts) => retryDelayMs(attempts)),
  [60_000, 300_000, 1_800_000, 7_200_000],
);
assert.equal(retryDelayMs(MAX_ATTEMPTS), null);
assert.equal(retryDelayMs(MAX_ATTEMPTS + 3), null);
assert.equal(retryDelayMs(0), 60_000);

// Push provider errors
assert.equal(classifyPushError("DeviceNotRegistered"), "revoke");
assert.equal(classifyPushError("MessageTooBig"), "fatal");
assert.equal(classifyPushError("InvalidCredentials"), "fatal");
assert.equal(classifyPushError("MessageRateExceeded"), "retry");
assert.equal(classifyPushError(undefined), "retry");

// Quiet hours, Cuba time (EST in winter, UTC-5): 22:00-07:00
assert.equal(DEFAULT_QUIET_HOURS.timeZone, "America/Havana");
const at = (iso: string) => new Date(iso);
assert.equal(isQuietHour(at("2026-11-19T03:30:00Z")), true, "22:30 local");
assert.equal(isQuietHour(at("2026-11-19T11:59:00Z")), true, "06:59 local");
assert.equal(isQuietHour(at("2026-11-19T12:00:00Z")), false, "07:00 local");
assert.equal(isQuietHour(at("2026-11-19T20:00:00Z")), false, "15:00 local");
assert.equal(isQuietHour(at("2026-11-19T03:00:00Z")), true, "22:00 local");
assert.equal(isQuietHour(at("2026-11-19T02:59:00Z")), false, "21:59 local");
const afternoon = at("2026-11-19T20:00:00Z");
assert.equal(nextAllowedPushTime(afternoon).getTime(), afternoon.getTime());
const night = nextAllowedPushTime(at("2026-11-19T04:10:00Z"));
assert.ok(night.getTime() >= at("2026-11-19T12:00:00Z").getTime());
assert.ok(night.getTime() < at("2026-11-19T12:15:00Z").getTime());
assert.equal(isQuietHour(night), false);

// Quiet hours can be switched off for disposable test data, nothing else disables them
assert.equal(quietHoursFromEnv("off"), null);
assert.equal(quietHoursFromEnv(" OFF "), null);
assert.deepEqual(quietHoursFromEnv(undefined), DEFAULT_QUIET_HOURS);
assert.deepEqual(quietHoursFromEnv("false"), DEFAULT_QUIET_HOURS);

// Email
const email = renderEmail({
  subject: "Hola",
  heading: "<b>Hola</b>",
  paragraphs: ["a & b"],
  button: { label: "Abrir", url: "https://tienda.eav-labs.com/?a=1&b=2" },
});
assert.ok(email.html.includes("&lt;b&gt;Hola&lt;/b&gt;"), "escapes the heading");
assert.ok(email.html.includes("a &amp; b"), "escapes paragraphs");
assert.ok(email.html.includes("a=1&amp;b=2"), "escapes the link");
assert.ok(
  !renderEmail({
    subject: "x",
    heading: "x",
    paragraphs: [],
    button: { label: "x", url: "javascript:alert(1)" },
  }).html.includes("javascript:"),
  "only https links become buttons",
);
const reset = renderPasswordResetEmail("https://tienda.eav-labs.com/reset-password?token=t");
assert.equal(reset.subject, "Restablece tu contraseña de AgeStyles");
assert.ok(reset.html.includes('lang="es"'));

const invite = renderMemberInviteEmail({
  storeName: "Bazar <YM>",
  acceptUrl: "https://negocio.eav-labs.com/aceptar-invitacion?token=t",
});
assert.equal(invite.subject, "Te han invitado a Bazar <YM> en AgeStyles");
assert.ok(
  invite.html.includes("Bazar &lt;YM&gt;") && !invite.html.includes("<YM>"),
  "store name escaped",
);
assert.ok(invite.html.includes("aceptar-invitacion?token=t"));
assert.equal(
  renderMemberInviteEmail({ storeName: null, acceptUrl: "http://x" }).html.includes("<a "),
  false,
);

console.log("notifications rules: ok");

// Expo client with a fake transport
import {
  ExpoPushClient,
  ExpoRequestError,
  classifyPushError,
  decodeTicketRef,
  encodeTicketRef,
} from "../src/expo.ts";

const calls: { url: string; body: unknown; headers: Record<string, string> }[] = [];
const fakeFetch =
  (respond: (url: string, body: unknown) => unknown, status = 200) =>
  async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    return { ok: status === 200, status, json: async () => respond(url, body) };
  };

const messages = Array.from({ length: 205 }, (_, index) => ({
  to: `ExponentPushToken[token${index}abcd]`,
  title: "t",
  body: "b",
}));
const sendClient = new ExpoPushClient({
  accessToken: "secret",
  fetch: fakeFetch((_url, body) => ({
    data: (body as { to: string }[]).map((message, index) =>
      message.to.endsWith("7abcd]")
        ? { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } }
        : message.to.endsWith("9abcd]")
          ? { status: "error", message: "slow", details: { error: "MessageRateExceeded" } }
          : { status: "ok", id: `ticket-${message.to}-${index}` },
    ),
  })),
});
const sent = await sendClient.send(messages);
assert.equal(sent.length, 205);
assert.equal(calls.length, 3, "205 messages go in 3 batches of at most 100");
assert.deepEqual(
  calls.map((call) => (call.body as unknown[]).length),
  [100, 100, 5],
);
assert.equal(calls[0].headers.authorization, "Bearer secret");
assert.equal((calls[0].body as { channelId: string }[])[0].channelId, "default");
assert.deepEqual(sent[7], { ok: false, code: "DeviceNotRegistered", action: "revoke" });
assert.deepEqual(sent[9], { ok: false, code: "MessageRateExceeded", action: "retry" });
assert.equal(sent[0].ok, true);

const mixedBatchSizes: number[] = [];
let rejectSecondToken = false;
const mixedClient = new ExpoPushClient({
  fetch: async (_url, init) => {
    const batch = JSON.parse(init.body) as { to: string }[];
    mixedBatchSizes.push(batch.length);
    if (batch.length > 1) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ errors: [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS" }] }),
      };
    }
    if (rejectSecondToken && batch[0].to === messages[1].to) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ status: "ok", id: `ticket-${batch[0].to}` }] }),
    };
  },
});
assert.deepEqual(await mixedClient.send(messages.slice(0, 2)), [
  { ok: true, ticketId: `ticket-${messages[0].to}` },
  { ok: true, ticketId: `ticket-${messages[1].to}` },
]);
assert.deepEqual(mixedBatchSizes, [2, 1, 1]);

rejectSecondToken = true;
assert.deepEqual(await mixedClient.send(messages.slice(0, 2)), [
  { ok: true, ticketId: `ticket-${messages[0].to}` },
  { ok: false, action: "retry", code: "http_503" },
]);

const brokenClient = new ExpoPushClient({ fetch: fakeFetch(() => ({}), 503) });
await assert.rejects(
  () => brokenClient.send([messages[0]]),
  (error: unknown) => error instanceof ExpoRequestError && error.message === "http_503",
);
const shortClient = new ExpoPushClient({ fetch: fakeFetch(() => ({ data: [] })) });
await assert.rejects(
  () => shortClient.send([messages[0]]),
  (error: unknown) => error instanceof ExpoRequestError && error.message === "invalid_response",
);
const throwingClient = new ExpoPushClient({
  fetch: async () => {
    throw new Error("offline");
  },
});
await assert.rejects(
  () => throwingClient.send([messages[0]]),
  (error: unknown) => error instanceof ExpoRequestError && error.message === "network_error",
);

calls.length = 0;
const receiptClient = new ExpoPushClient({
  fetch: fakeFetch((_url, body) => ({
    data: Object.fromEntries(
      (body as { ids: string[] }).ids.map((id) => [
        id,
        id === "dead"
          ? { status: "error", details: { error: "DeviceNotRegistered" } }
          : { status: "ok" },
      ]),
    ),
  })),
});
const receipts = await receiptClient.receipts([
  "a",
  "dead",
  ...Array.from({ length: 300 }, (_, i) => `x${i}`),
]);
assert.equal(calls.length, 2, "302 receipts are read in 2 requests");
assert.deepEqual(receipts.get("dead"), {
  ok: false,
  code: "DeviceNotRegistered",
  action: "revoke",
});
assert.equal(receipts.get("a")?.ok, true);

assert.equal(
  encodeTicketRef([
    { deviceId: "adevice_1", ticketId: "t1" },
    { deviceId: "adevice_2", ticketId: "t2" },
  ]),
  "adevice_1=t1,adevice_2=t2",
);
assert.deepEqual(decodeTicketRef("adevice_1=t1,adevice_2=t2"), [
  { deviceId: "adevice_1", ticketId: "t1" },
  { deviceId: "adevice_2", ticketId: "t2" },
]);
assert.deepEqual(decodeTicketRef(null), []);
assert.deepEqual(decodeTicketRef("broken,=x,y="), []);

// The Expo base URL is https or loopback only
assert.throws(
  () => new ExpoPushClient({ baseUrl: "http://exp.host/--/api/v2" }),
  (error: unknown) => error instanceof ExpoRequestError && error.message === "invalid_base_url",
);
assert.throws(
  () => new ExpoPushClient({ baseUrl: "http://evil.example/--/api/v2" }),
  ExpoRequestError,
);
calls.length = 0;
const loopback = new ExpoPushClient({
  baseUrl: "http://127.0.0.1:19290/--/api/v2/",
  fetch: fakeFetch(() => ({ data: [{ status: "ok", id: "t" }] })),
});
await loopback.send([messages[0]]);
assert.equal(calls[0].url, "http://127.0.0.1:19290/--/api/v2/push/send");

console.log("notifications expo client: ok");

// AG-40: administration recipient and new process steps.
{
  const {
    renderNotification: render,
    EVENTS: events,
    RECIPIENT_TYPES: types,
  } = await import("../src/rules.ts");
  assert.ok(types.includes("user"));
  // AG-257: nobody turns off the warning that the accounts of the store changed.
  const { resolveDeliveryChannels: channels } = await import("../src/rules.ts");
  assert.deepEqual(
    channels(events.seller_payment_details_changed, [
      { group: "account", channel: "push", enabled: false },
      { group: "account", channel: "email", enabled: false },
    ]),
    ["push", "email"],
  );
  assert.match(
    render("seller_payment_details_changed", { store: "Bodega", by: "Ana" }).body,
    /^Ana cambió las formas de cobro de Bodega/,
  );
  for (const code of [
    "admin_store_registered",
    "admin_store_renamed",
    "admin_product_review",
    "admin_payment_proof",
    "admin_category_request",
  ]) {
    assert.equal(
      (events as Record<string, { recipient: string; group: string }>)[code].recipient,
      "user",
    );
    assert.equal(
      (events as Record<string, { recipient: string; group: string }>)[code].group,
      "marketplace",
    );
  }
  assert.equal(
    render("admin_category_request", { store: "Bodega", request: "Artesanía" }).body,
    "Bodega pide la categoría «Artesanía».",
  );
  assert.equal(
    render("seller_category_request_resolved", { outcome: "approved", category: "Artesanía" })
      .title,
    "Categoría creada",
  );
  assert.match(
    render("seller_category_request_resolved", {
      outcome: "rejected",
      request: "X",
      note: "Ya existe",
    }).body,
    /Motivo: Ya existe/,
  );
  assert.equal(
    render("agent_commission_earned", { amount: "1,50 US$" }).body,
    "Una compra online con tu código de gestor te genera 1,50 US$ de comisión.",
  );
  assert.equal(
    render("seller_payment_verified", { order_id: "order_1" }).target?.params?.id,
    "order_1",
  );
  console.log("notifications AG-40: ok");
}

// AG-223: catalogue requests.
{
  const { renderNotification: render } = await import("../src/rules.ts");
  assert.equal(
    render("admin_catalog_request", { store: "Bodega", request_id: "ctreq_1" }).target?.params?.id,
    "ctreq_1",
  );
  assert.equal(
    render("seller_catalog_request_updated", { status: "ready" }).title,
    "Tu catálogo está listo",
  );
  assert.equal(render("seller_catalog_request_updated", { message: "¿Tallas?" }).body, "¿Tallas?");
  assert.ok(
    render("seller_catalog_request_updated", { status: "needs_info", message: "x".repeat(900) })
      .body.length <= 160,
  );
}

// AG-82: plan notices read naturally in Spanish.
{
  const { renderNotification: render } = await import("../src/rules.ts");
  assert.equal(
    render("seller_plan_expires_soon", { plan: "Emprendedor", date: "8 dic 2026" }).body,
    "Tu plan Emprendedor vence el 8 dic 2026. Paga para no perder funciones.",
  );
  assert.equal(
    render("seller_plan_expires_soon", {}).body,
    "Tu plan vence pronto. Paga para no perder funciones.",
  );
  assert.equal(
    render("seller_plan_hiding", { count: 6 }).body.startsWith("Se ocultaron 6 productos"),
    true,
  );
  assert.equal(
    render("seller_plan_payment_decided", {
      decision: "approved",
      plan: "Negocio",
      date: "4 ene 2027",
    }).body,
    "Tu plan Negocio está activo hasta el 4 ene 2027.",
  );
  assert.equal(
    render("seller_plan_payment_decided", { decision: "rejected", reason: "no llegó" }).body,
    "No pudimos confirmar tu pago: no llegó",
  );
  assert.equal(render("admin_plan_payment", { store: "La Casita" }).target?.screen, "admin-plans");
  console.log("plan notices: ok");
}
