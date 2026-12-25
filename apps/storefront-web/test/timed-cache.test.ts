import assert from "node:assert/strict";
import test from "node:test";
import { createTimedCache } from "../src/lib/timed-cache.ts";

const policy = { freshMs: 10, maxAgeMs: 100 };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("fresh answers come from memory, stale ones refresh and old ones wait", async () => {
  let time = 0;
  let calls = 0;
  const cached = createTimedCache({ now: () => time });
  const read = () => cached("k", async () => ++calls, policy);
  assert.equal(await read(), 1);
  time = 5;
  assert.equal(await read(), 1);
  time = 50;
  assert.equal(await read(), 1);
  await tick();
  assert.equal(calls, 2);
  assert.equal(await read(), 2);
  time = 500;
  assert.equal(await read(), 3);
});

test("simultaneous visits share one request", async () => {
  let calls = 0;
  const cached = createTimedCache();
  const read = () => cached("k", async () => ++calls, policy);
  assert.deepEqual(await Promise.all([read(), read(), read()]), [1, 1, 1]);
});

test("failures and rejected answers are not kept", async () => {
  let calls = 0;
  const cached = createTimedCache();
  await assert.rejects(cached("k", async () => Promise.reject(new Error("api")), policy));
  const read = () =>
    cached("k", async () => ({ error: ++calls === 1 }), { ...policy, keep: (v) => !v.error });
  assert.equal((await read()).error, true);
  assert.equal((await read()).error, false);
  assert.equal((await read()).error, false);
  assert.equal(calls, 2);
});

test("a failed refresh keeps the last answer until it is too old", async () => {
  let time = 0;
  let broken = false;
  const cached = createTimedCache({ now: () => time });
  const read = () =>
    cached("k", async () => (broken ? Promise.reject(new Error("api")) : "ok"), policy);
  await read();
  broken = true;
  time = 50;
  assert.equal(await read(), "ok");
  await tick();
  time = 500;
  await assert.rejects(read());
});
