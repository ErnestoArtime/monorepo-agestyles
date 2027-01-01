import assert from "node:assert/strict";
import { test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const { changeBuyerPassword, changePassword, closeOtherSessions, parseName } =
  await import("../src/lib/my-account.ts");
const { endedBuyerSession, openSessionGate, sessionEnded } =
  await import("../src/lib/business-sessions.ts");

function fixture({ metadata = { member_id: "mem_1", user_id: "user_1" }, admin = true } = {}) {
  const cache = new Map();
  const state = { password: "la-de-siempre", updates: 0, silenced: [] };
  const identity = {
    id: "authid_1",
    app_metadata: metadata,
    provider_identities: [{ provider: "emailpass", entity_id: "ana@tienda.com" }],
  };
  const services = {
    [Modules.AUTH]: {
      retrieveAuthIdentity: async () => identity,
      listAuthMfa: async () => [],
      authenticate: async (_provider, { body }) => {
        assert.equal(body.email, "ana@tienda.com");
        return body.password === state.password
          ? { success: true, authIdentity: { id: identity.id } }
          : { success: false };
      },
      updateProvider: async (_provider, { entity_id, password }) => {
        assert.equal(entity_id, "ana@tienda.com");
        state.password = password;
        state.updates += 1;
        return { success: true };
      },
    },
    [Modules.CACHE]: {
      get: async (key) => cache.get(key) ?? null,
      set: async (key, value) => void cache.set(key, value),
      invalidate: async (key) => void cache.delete(key),
    },
    agestylesNotifications: {
      activeDevices: async ({ actor_id }) =>
        ["mem_1", "cus_1"].includes(actor_id)
          ? [{ id: "adevice_here" }, { id: "adevice_lost" }]
          : [],
      revokeDevice: async (id) => void state.silenced.push(id),
    },
    user: { listUsers: async () => (admin ? [{ id: "user_1" }] : []) },
    [ContainerRegistrationKeys.CONFIG_MODULE]: {
      projectConfig: { http: { jwtExpiresIn: "1d", jwtSecret: "disposable-unit-test-only" } },
    },
  };
  const scope = { resolve: (name) => services[name] };
  const request = (body, auth = {}) => ({
    scope,
    body,
    auth_context: {
      actor_id: "mem_1",
      actor_type: "member",
      auth_identity_id: "authid_1",
      ...auth,
    },
  });
  return { scope, state, request };
}
const claims = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
const old = Math.floor(Date.now() / 1000) - 60;

test("changing the password asks for the current one and closes the other devices", async () => {
  const { scope, state, request } = fixture();
  const tokens = await changePassword(
    request({
      current_password: "la-de-siempre",
      new_password: "otra-mejor-1",
      device_id: "adevice_here",
    }),
  );
  assert.deepEqual(state.silenced, ["adevice_lost"]);
  assert.equal(state.password, "otra-mejor-1");
  assert.equal(await sessionEnded(scope, "authid_1", old), true);
  assert.equal(await sessionEnded(scope, "authid_1", undefined), true, "devices of before");
  assert.equal(await sessionEnded(scope, "authid_2", old), false, "nobody else is affected");
  for (const [actor, id] of [
    ["member", "mem_1"],
    ["user", "user_1"],
  ]) {
    const token = claims(tokens[actor]);
    assert.deepEqual([token.actor_type, token.actor_id], [actor, id]);
    assert.equal(token.renewed, undefined, "it may be remembered again on this device");
    assert.equal(await sessionEnded(scope, "authid_1", token.iat), false);
  }
});

test("a wrong password changes nothing, and five in a row stop the attempts", async () => {
  const { scope, state, request } = fixture();
  const wrong = { current_password: "x", new_password: "otra-mejor-1" };
  for (let i = 0; i < 5; i += 1)
    await assert.rejects(changePassword(request(wrong)), {
      type: "invalid_data",
      message: /actual no es correcta/,
    });
  await assert.rejects(
    changePassword(request({ ...wrong, current_password: "la-de-siempre" })),
    /Demasiados intentos/,
  );
  await assert.rejects(closeOtherSessions(request({ current_password: "x" })), /Demasiados/);
  assert.equal(state.updates, 0);
  assert.equal(await sessionEnded(scope, "authid_1", old), false);
});

test("weak or repeated passwords, and sessions that are not of a member, are refused", async () => {
  const { state, request } = fixture();
  const current_password = "la-de-siempre";
  for (const new_password of [undefined, "corta", "a".repeat(201), current_password])
    await assert.rejects(changePassword(request({ current_password, new_password })), {
      type: "invalid_data",
    });
  const good = { current_password, new_password: "otra-mejor-1" };
  for (const auth of [
    { actor_id: undefined },
    { actor_type: "customer" },
    { actor_type: "user", actor_id: "user_1" },
    { actor_id: "mem_other" },
  ])
    await assert.rejects(changePassword(request(good, auth)), { type: "unauthorized" });
  assert.equal(state.updates, 0);
});

test("closing the other devices never opens the administration to who lost it", async () => {
  const { request } = fixture({ admin: false });
  const tokens = await closeOtherSessions(request({ current_password: "la-de-siempre" }));
  assert.deepEqual(Object.keys(tokens), ["member"]);
  await assert.rejects(closeOtherSessions(fixture().request({})), /contraseña actual/);
});

test("a session closed from another device is told so; the others pass", async () => {
  const { scope, request } = fixture();
  await closeOtherSessions(request({ current_password: "la-de-siempre" }));
  const visit = async (auth_context, of = scope) => {
    let status = 200;
    const res = { status: (code) => ((status = code), { json() {} }) };
    let passed = false;
    await openSessionGate({ scope: of, auth_context }, res, () => (passed = true));
    return passed ? 200 : status;
  };
  assert.equal(await visit({ auth_identity_id: "authid_1", iat: old }), 401);
  assert.equal(await visit({ auth_identity_id: "authid_1", iat: old + 120 }), 200);
  assert.equal(await visit({ auth_identity_id: "authid_2", iat: old }), 200);
  assert.equal(await visit(undefined), 200);
  const broken = { resolve: () => ({ get: async () => Promise.reject(new Error("redis")) }) };
  assert.equal(await visit({ auth_identity_id: "authid_1", iat: old }, broken), 200);
});

const buyer = { actor_id: "cus_1", actor_type: "customer" };

test("a buyer changes the password with the current one and only the other devices close", async () => {
  const { scope, state, request } = fixture({ metadata: { customer_id: "cus_1" } });
  const body = { current_password: "la-de-siempre", new_password: "otra-mejor-1" };
  for (const wrong of [
    { ...body, current_password: "x" },
    { ...body, new_password: "corta" },
  ])
    await assert.rejects(changeBuyerPassword(request(wrong, buyer)), { type: "invalid_data" });
  await assert.rejects(changeBuyerPassword(request(body)), { type: "unauthorized" });
  await assert.rejects(changeBuyerPassword(request(body, { ...buyer, actor_id: "cus_2" })), {
    type: "unauthorized",
  });
  assert.equal(state.updates, 0);

  const { token } = await changeBuyerPassword(
    request({ ...body, device_id: "adevice_here" }, buyer),
  );
  assert.equal(state.password, "otra-mejor-1");
  assert.deepEqual(state.silenced, ["adevice_lost"]);
  const { actor_type, actor_id, iat } = claims(token);
  assert.deepEqual([actor_type, actor_id], ["customer", "cus_1"]);

  const visit = async (openedAt) => {
    const req = {
      scope,
      headers: { authorization: "Bearer x" },
      auth_context: { auth_identity_id: "authid_1", iat: openedAt },
    };
    let passed = false;
    await endedBuyerSession(req, {}, () => (passed = true));
    assert.equal(passed, true, "a public route still answers, as to a guest");
    return Boolean(req.auth_context && req.headers.authorization);
  };
  assert.equal(await visit(old), false);
  assert.equal(await visit(iat), true);
});

test("five wrong passwords stop a buyer's attempts too", async () => {
  const { state, request } = fixture({ metadata: { customer_id: "cus_1" } });
  const wrong = { current_password: "x", new_password: "otra-mejor-1" };
  for (let i = 0; i < 5; i += 1)
    await assert.rejects(changeBuyerPassword(request(wrong, buyer)), /actual no es correcta/);
  await assert.rejects(
    changeBuyerPassword(request({ ...wrong, current_password: "la-de-siempre" }, buyer)),
    /Demasiados intentos/,
  );
  assert.equal(state.updates, 0);
});

test("who also enters Negocio changes it there, and Negocio never closes the Tienda", async () => {
  const both = fixture({ metadata: { customer_id: "cus_1", member_id: "mem_1" } });
  const body = { current_password: "la-de-siempre", new_password: "otra-mejor-1" };
  await assert.rejects(changeBuyerPassword(both.request(body, buyer)), {
    type: "not_allowed",
    message: /Negocio/,
  });
  assert.equal(both.state.updates, 0);
  await changePassword(both.request(body));
  assert.equal(await sessionEnded(both.scope, "authid_1", old, "tienda"), false);
});

test("the name is cleaned and cannot be empty", () => {
  assert.deepEqual(parseName({ first_name: "  Ana  María ", last_name: "" }), {
    first_name: "Ana María",
    last_name: null,
  });
  for (const body of [null, {}, { first_name: " " }, { first_name: "a".repeat(61) }])
    assert.throws(() => parseName(body), { type: "invalid_data" });
});
