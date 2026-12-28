import test from "node:test";
import assert from "node:assert/strict";
import { deviceSession } from "../lib/device-session.ts";
const grant = { device: "device", proof: "first" };
const next = { token: "jwt", proof: "second" };

test("signing in once only populates memory and never calls renewal", async () => {
  const saved = [];
  const s = deviceSession(assert.fail, async (p) => saved.push(p));
  await s.setItem("token", "member");
  assert.equal(await s.getItem(), "member");
  assert.equal(s.grant(), null);
  assert.deepEqual(saved, []);
});
test("parallel requests share one renewal and only the rotated proof is persisted", async () => {
  let calls = 0;
  const saved = [];
  const s = deviceSession(
    async (g) => {
      calls++;
      assert.deepEqual(g, grant);
      return next;
    },
    async (p) => saved.push(p),
  );
  s.attach(grant, null);
  assert.deepEqual(await Promise.all([s.getItem(), s.getItem()]), ["jwt", "jwt"]);
  assert.equal(await s.getItem(), "jwt");
  assert.equal(calls, 1);
  assert.deepEqual(saved, ["second"]);
  assert.deepEqual(s.grant(), { ...grant, proof: "second" });
});
test("refreshes during continued use before the day-long token expires", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 });
  const s = deviceSession(
    async () => next,
    async () => {},
  );
  s.attach(grant, "old");
  assert.equal(await s.getItem(), "old");
  t.mock.timers.tick(21 * 3600_000);
  assert.equal(await s.getItem(), "jwt");
});
test("offline startup preserves the grant, a rejected renewal clears it", async () => {
  let offline = true;
  const saved = [];
  const s = deviceSession(
    async () => {
      if (offline) throw Error("offline");
      return null;
    },
    async (p) => saved.push(p),
  );
  s.attach(grant, null);
  await assert.rejects(s.getItem(), /offline/);
  assert.deepEqual(s.grant(), grant);
  offline = false;
  assert.equal(await s.getItem(), null);
  assert.equal(s.grant(), null);
  assert.deepEqual(saved, [null]);
});
test("late replies cannot reopen the previous account after sign out", async () => {
  const pending = Promise.withResolvers();
  const saved = [];
  const s = deviceSession(
    () => pending.promise,
    async (p) => saved.push(p),
  );
  s.attach(grant, null);
  const wait = s.getItem();
  await s.removeItem();
  await s.setItem("token", "new-account");
  pending.resolve(next);
  assert.equal(await wait, null);
  assert.equal(await s.getItem(), "new-account");
  assert.deepEqual(saved, [null]);
});
