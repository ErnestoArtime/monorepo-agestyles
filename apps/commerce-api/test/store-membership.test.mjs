import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import "./fixtures/relative-ts.mjs";

const names = [
  "addSellerMemberWorkflow",
  "createMemberInvitesWorkflow",
  "removeSellerMemberWorkflow",
  "updateMemberRoleWorkflow",
  "updateSellersWorkflow",
];
const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "@mercurjs/core/workflows"
      ? {
          shortCircuit: true,
          url: `data:text/javascript,${names.map((name) => `export const ${name}=scope=>({run:({input})=>scope.run("${name}",input)});`).join("")}`,
        }
      : next(specifier, context),
});
const { leaveManagedStores, makeOwner, manageStore, stopManaging, wronglyOwner } =
  await import("../src/lib/store-membership.ts");
hooks.deregister();

const ADMIN = "role_seller_administration";
let members, identity, status;
beforeEach(() => {
  status = "open";
  members = [
    { id: "sm_1", seller_id: "sel_1", member_id: "mem_owner", role_id: ADMIN, is_owner: true },
    { id: "sm_2", seller_id: "sel_1", member_id: "mem_2", role_id: "role_seller_support" },
  ];
  identity = {
    id: "auth_1",
    app_metadata: { user_id: "user_1" },
    provider_identities: [{ provider: "emailpass", entity_id: "jefa@example.com" }],
  };
});
const matches = (filters) => (row) =>
  Object.entries(filters).every(([key, value]) => (row[key] ?? false) === value);
const service = {
  listSellerMembers: async (filters) => members.filter(matches(filters)).map((row) => ({ ...row })),
  updateSellerMembers: async (rows) => {
    for (const row of rows)
      Object.assign(
        members.find(({ id }) => id === row.id),
        row,
      );
  },
  upsertMembers: async () => [{ id: "mem_admin" }],
  listMemberInvites: async () => [],
};
const scope = {
  resolve: (name) =>
    ({
      seller: service,
      [ContainerRegistrationKeys.QUERY]: {
        graph: async ({ entity }) => ({
          data: entity === "seller" ? [{ id: "sel_1", status }] : [{ first_name: "Jefa" }],
        }),
      },
      [Modules.LOCKING]: { execute: (_key, work) => work() },
      [Modules.AUTH]: {
        retrieveAuthIdentity: async () => identity,
        updateAuthIdentities: async ({ app_metadata }) => Object.assign(identity, { app_metadata }),
      },
      [ContainerRegistrationKeys.CONFIG_MODULE]: {
        projectConfig: { http: { jwtSecret: "prueba", jwtExpiresIn: "1d" } },
      },
    })[name],
  run: async (name, input) => {
    if (name === "addSellerMemberWorkflow")
      members.push({ id: "sm_new", is_owner: false, metadata: null, ...input });
    if (name === "updateMemberRoleWorkflow")
      members.find(({ id }) => id === input.seller_member_id).role_id = input.role_id;
    if (name === "removeSellerMemberWorkflow")
      members = members.filter(({ id }) => id !== input.seller_member_id);
    return { result: [] };
  },
};
const req = (auth) => ({
  scope,
  params: { id: "sel_1" },
  auth_context: { actor_type: "user", actor_id: "user_1", auth_identity_id: "auth_1", ...auth },
});
const claims = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());

test("an administrator without any store joins as «Administración», only once and never as owner", async () => {
  const first = await manageStore(req());
  await manageStore(req());
  const mine = members.filter(({ member_id }) => member_id === "mem_admin");
  assert.deepEqual([mine.length, mine[0].role_id, mine[0].is_owner], [1, ADMIN, false]);
  const { actor_type, actor_id, auth_identity_id } = claims(first.token);
  assert.deepEqual([actor_type, actor_id, auth_identity_id], ["member", "mem_admin", "auth_1"]);
  await stopManaging(req());
  assert.equal(members.length, 2);
});

test("only an administrator, with its own login, can", async () => {
  await assert.rejects(manageStore(req({ actor_type: "member", actor_id: "mem_2" })), /Administ/);
  identity.app_metadata = { user_id: "user_9" };
  await assert.rejects(manageStore(req()), /Vuelve a entrar/);
  identity.app_metadata = { user_id: "user_1" };
  status = "terminated";
  await assert.rejects(manageStore(req()), /cerrada/);
  assert.equal(members.length, 2);
});

test("who already had a role gets it back, and losing the administration also leaves the store", async () => {
  identity.app_metadata.member_id = "mem_2";
  await manageStore(req());
  assert.equal(members[1].role_id, ADMIN);
  await leaveManagedStores(scope, "mem_2");
  assert.equal(members[1].role_id, "role_seller_support");
  // Its own role is not something it «manages».
  await leaveManagedStores(scope, "mem_2");
  assert.equal(members.length, 2);
});

test("an owner is not taken out, and there is one at a time", async () => {
  identity.app_metadata.member_id = "mem_owner";
  await assert.rejects(stopManaging(req()), /propietari/);
  assert.equal(await makeOwner(scope, "sel_1", "sm_2"), true);
  assert.equal(await makeOwner(scope, "sel_1", "sm_2"), false);
  assert.deepEqual(
    members.map(({ is_owner, role_id }) => [is_owner, role_id]),
    [
      [false, ADMIN],
      [true, ADMIN],
    ],
  );
  await assert.rejects(makeOwner(scope, "sel_1", "sm_other"), /ya no está/);
});

test("in a store without owner, only who was invited to be it becomes one", () => {
  assert.equal(wronglyOwner({ role_id: ADMIN, metadata: { agestyles_owner: true } }, false), false);
  assert.equal(wronglyOwner({ role_id: ADMIN }, true), true);
  assert.equal(wronglyOwner({ role_id: "role_seller_support" }, false), true);
  assert.equal(wronglyOwner({ role_id: ADMIN }, false), false);
});
