import assert from "node:assert/strict";
import test from "node:test";
import { isNetworkError, mayBeSaved, withNetworkRetry } from "../lib/network.ts";

test("only failures without an HTTP answer count as network errors", () => {
  assert.equal(isNetworkError(new TypeError("Network request failed")), true);
  assert.equal(isNetworkError(new Error("Failed to fetch")), true);
  assert.equal(isNetworkError(Object.assign(new Error("Not found"), { status: 404 })), false);
  assert.equal(isNetworkError(Object.assign(new Error("Bad gateway"), { status: 502 })), false);
  assert.equal(isNetworkError(new Error("Revisa los valores")), false);
  assert.equal(isNetworkError(new TypeError("Cannot read properties of undefined")), false);
  assert.equal(isNetworkError(new DOMException("Aborted", "AbortError")), false);
  assert.equal(isNetworkError(new TypeError("fetch failed")), true);
  assert.equal(isNetworkError(null), false);
});

test("retries network failures and then succeeds", async () => {
  const waits = [];
  let calls = 0;
  const result = await withNetworkRetry(
    async () => {
      calls += 1;
      if (calls < 3) throw new TypeError("Network request failed");
      return "ok";
    },
    [1000, 3000],
    async (ms) => void waits.push(ms),
  );
  assert.equal(result, "ok");
  assert.deepEqual(waits, [1000, 3000]);
});

test("gives up after the last delay and never retries server answers", async () => {
  let calls = 0;
  await assert.rejects(
    withNetworkRetry(
      async () => {
        calls += 1;
        throw new TypeError("Network request failed");
      },
      [1, 1],
      async () => {},
    ),
  );
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(
    withNetworkRetry(
      async () => {
        calls += 1;
        throw Object.assign(new Error("Forbidden"), { status: 403 });
      },
      [1, 1],
      async () => {},
    ),
  );
  assert.equal(calls, 1);
});

test("a write is in doubt without an answer or with a broken server, never after a refusal", () => {
  const answered = (status) => Object.assign(new Error("x"), { status });
  for (const cause of [
    new TypeError("Network request failed"),
    new Error("x"),
    null,
    answered(502),
    answered(408),
  ])
    assert.equal(mayBeSaved(cause), true);
  for (const status of [400, 401, 403, 404, 409, 429])
    assert.equal(mayBeSaved(answered(status)), false);
});
