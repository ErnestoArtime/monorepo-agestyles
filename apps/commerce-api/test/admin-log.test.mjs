import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
import { describeWrite, logLabel } from "../src/lib/admin-log-rules.ts";

test("a change is told by what was done and on what, never by its body", () => {
  assert.deepEqual(
    describeWrite("POST", "/admin/sellers/sel_01ABC/suspend?x=1", { reason: "Debe dinero" }),
    {
      area: "stores",
      action: "POST /admin/sellers/:id/suspend",
      target_id: "sel_01ABC",
      detail: null,
    },
  );
  const entry = describeWrite("POST", "/admin/agestyles/people", {
    action: "grant_admin",
    email: "ana@correo.cu",
    password: "secreta",
    seller_id: "sel_01ABC",
  });
  assert.equal(entry.target_id, "sel_01ABC");
  assert.deepEqual(entry.detail, { action: "grant_admin" });
  assert.doesNotMatch(JSON.stringify(entry), /ana@|secreta/);
  // A token in the address is not kept either.
  assert.doesNotMatch(
    JSON.stringify(describeWrite("POST", "/admin/invites/accept?token=abc", {})),
    /abc/,
  );
});

test("reading is not a change, and an unknown route is recorded too", () => {
  assert.equal(describeWrite("GET", "/admin/orders", null), null);
  assert.equal(describeWrite("POST", "/admin/agestyles/notifications/read", {}), null);
  assert.equal(describeWrite("POST", "/admin/agestyles/algo-nuevo", {}).area, "other");
  assert.equal(logLabel("POST /admin/agestyles/algo-nuevo"), "Otro cambio");
  assert.equal(
    logLabel("POST /admin/agestyles/reviews/:id", { action: "hide" }),
    "Moderó una opinión · ocultar",
  );
});

test("a change says which plan, store or list it was about, and nobody's email", () => {
  const plans = (body) => describeWrite("POST", "/admin/agestyles/plans", body);
  const given = plans({ action: "assign", seller_id: "sel_1", plan_id: "negocio", note: "Ana" });
  assert.deepEqual(
    [given.target_id, given.detail],
    ["sel_1", { action: "assign", plan: "negocio" }],
  );
  assert.equal(
    logLabel(given.action, given.detail, new Map([["negocio", "Negocio"]])),
    "Cambió los planes · plan de una tienda · «Negocio»",
  );
  assert.equal(
    plans({ action: "save_plan", plan: { name: "Plan Único" } }).detail.plan,
    "plan-unico",
  );
  const notice = (audience) =>
    describeWrite("POST", "/admin/agestyles/announcements", { audience, title: "Hola" });
  assert.equal(notice("sel_1AB").target_id, "sel_1AB");
  assert.equal(
    logLabel(notice("all").action, notice("all").detail),
    "Escribió a las tiendas · a todas",
  );
  const role = describeWrite("POST", "/admin/agestyles/people", {
    action: "change_role",
    email: "ana@correo.cu",
    seller_member_id: "selmem_1",
  });
  assert.equal(role.target_id, "selmem_1");
  assert.doesNotMatch(JSON.stringify(role), /ana@/);
});

test("it writes after a good answer, not after a bad one, and its failure breaks nothing", async () => {
  const { recordAdminWrites } = await import("../src/lib/admin-log.ts");
  const run = async (statusCode, fail) => {
    const saved = [];
    let finish;
    let passed = false;
    const req = {
      method: "POST",
      originalUrl: "/admin/sellers/sel_1/approve",
      body: {},
      auth_context: { actor_id: "user_1", actor_type: "user" },
      scope: {
        resolve: () => ({
          raw: async (_sql, values) => {
            if (fail) throw new Error("sin tabla");
            saved.push(values);
          },
        }),
      },
    };
    recordAdminWrites(
      req,
      { statusCode, once: (_name, fn) => (finish = fn) },
      () => (passed = true),
    );
    assert.equal(passed, true);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    return saved;
  };
  const [row] = await run(200);
  assert.equal(row.actor, "user_1");
  assert.equal(row.target, "sel_1");
  assert.deepEqual(await run(409), []);
  const quiet = console.error;
  console.error = () => {};
  assert.deepEqual(await run(200, true), []);
  console.error = quiet;
});
