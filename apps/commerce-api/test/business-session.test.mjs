import assert from "node:assert/strict";
import test from "node:test";
import { Modules, ContainerRegistrationKeys } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const { POST } = await import("../src/api/business-session/[actor]/[action]/route.ts");

function fixture(actor) {
  const store = new Map();
  const account = { active: true, changed: new Date(1000), mfa: false };
  const identity = { id: "identity", app_metadata: { [actor + "_id"]: "owner" } };
  const services = {
    [Modules.AUTH]: {
      listAuthIdentities: async () => [
        {
          ...identity,
          provider_identities: [
            { provider: "emailpass", id: "provider", updated_at: account.changed },
          ],
        },
      ],
      listAuthMfa: async () => (account.mfa ? [{}] : []),
    },
    [Modules.CACHE]: {
      get: async (key) => store.get(key),
      set: async (key, data, ttl) => {
        assert.equal(ttl, 2592000);
        store.set(key, data);
      },
      invalidate: async (key) => store.delete(key),
    },
    [Modules.LOCKING]: { execute: async (_, run) => run() },
    [ContainerRegistrationKeys.CONFIG_MODULE]: {
      projectConfig: { http: { jwtExpiresIn: "1d", jwtSecret: "disposable-unit-test-only" } },
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }) => {
        assert.equal(entity, actor === "user" ? "user" : "seller_member");
        assert.equal(filters[actor === "user" ? "id" : "member_id"], "owner");
        return { data: account.active ? [{ id: "owner" }] : [] };
      },
    },
  };
  const call = async (action, body = {}, overrides = {}) => {
    const req = {
      scope: { resolve: (key) => services[key] },
      params: { actor, action },
      body,
      auth_context: {
        actor_type: actor,
        actor_id: "owner",
        auth_provider: "emailpass",
        auth_identity_id: identity.id,
        iat: Date.now() / 1000,
        ...overrides,
      },
    };
    const res = {
      code: 200,
      status(code) {
        this.code = code;
        return this;
      },
      setHeader() {},
      json(data) {
        return { status: this.code, data };
      },
    };
    return POST(req, res);
  };
  return { call, account, store };
}
for (const actor of ["member", "user"]) {
  test(actor + " loses its remembered devices when they are closed from another one", async () => {
    const { call, store } = fixture(actor);
    const { data } = await call("start");
    store.set("negocio-session-cut:identity", { at: Date.now() / 1000 + 60 });
    assert.equal((await call("renew", data)).status, 401);
    const late = await call("start", {}, { iat: Date.now() / 1000 });
    assert.equal(late.status, 401, "nor remembers a session of before");
    store.delete("negocio-session-cut:identity");
    assert.equal((await call("renew", data)).status, 401, "the device was forgotten");
  });
  test(
    actor + " only grants a device session after a fresh password login for this actor",
    async () => {
      const { call } = fixture(actor);
      for (const invalid of [
        { iat: 1 },
        { renewed: true },
        { actor_id: "other" },
        { actor_type: "customer" },
        { auth_provider: "other" },
      ])
        assert.equal((await call("start", {}, invalid)).status, 401);
      const { data } = await call("start");
      const renewed = await call("renew", data);
      assert.equal(renewed.status, 200);
      assert.equal((await call("renew", data)).status, 401);
      const current = { device: data.device, proof: renewed.data.proof };
      assert.equal((await call("end", current)).status, 200);
      assert.equal((await call("renew", current)).status, 401);
    },
  );
  test(
    actor + " invalidates remembered access on password change, removal or MFA activation",
    async () => {
      for (const change of [{ changed: new Date(2000) }, { active: false }, { mfa: true }]) {
        const { call, account } = fixture(actor);
        const { data } = await call("start");
        Object.assign(account, change);
        assert.equal((await call("renew", data)).status, 401);
        Object.assign(account, { active: true, mfa: false, changed: new Date(1000) });
        assert.equal((await call("renew", data)).status, 401);
      }
    },
  );
}
