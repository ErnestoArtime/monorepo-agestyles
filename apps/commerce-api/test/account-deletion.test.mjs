import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteOwnAccount } from "../src/lib/account-deletion.ts";

const setup = (metadata = { customer_id: "cus_1" }, password = "clave-buena") => {
  const statements = [];
  const trx = {
    raw: async (sql, bindings) => (statements.push([sql, bindings]), { rows: [] }),
  };
  const services = {
    auth: {
      retrieveAuthIdentity: async (id) => ({
        id,
        app_metadata: metadata,
        provider_identities: [{ provider: "emailpass", entity_id: "ana@example.com" }],
      }),
      authenticate: async (_provider, { body }) =>
        body.email === "ana@example.com" && body.password === password
          ? { success: true, authIdentity: { id: "authid_1" } }
          : { success: false },
    },
    __pg_connection__: { ...trx, transaction: (run) => run(trx) },
  };
  return { statements, scope: { resolve: (key) => services[key] } };
};
const input = { customerId: "cus_1", authIdentityId: "authid_1", password: "clave-buena" };

test("the account is only deleted with its own password", async () => {
  const { scope, statements } = setup();
  await assert.rejects(deleteOwnAccount(scope, { ...input, password: "otra" }), /no es correcta/);
  await assert.rejects(deleteOwnAccount(scope, { ...input, password: "" }), /Escribe tu/);
  await assert.rejects(
    deleteOwnAccount(scope, { ...input, customerId: "cus_2" }),
    /Vuelve a entrar/,
  );
  assert.equal(statements.length, 0);
  await deleteOwnAccount(scope, input);
  assert.match(statements[0][0], /update customer set email = null/);
  assert.match(statements.at(-1)[0], /delete from auth_identity/);
  assert.deepEqual(statements.at(-1)[1], { id: "authid_1" });
});

test("a login that also manages a store or the administration is not deleted", async () => {
  for (const role of [{ member_id: "mem_1" }, { user_id: "user_1" }]) {
    const { scope, statements } = setup({ customer_id: "cus_1", ...role });
    await assert.rejects(deleteOwnAccount(scope, input), /gestiona una tienda/);
    assert.equal(statements.length, 0);
  }
});
