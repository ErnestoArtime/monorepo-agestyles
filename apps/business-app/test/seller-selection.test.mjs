import assert from "node:assert/strict";
import test from "node:test";
import { sellerSelectionQueue } from "../lib/seller-selection.ts";

test("the last selection wins even when the previous request is still in flight", async () => {
  const queue = sellerSelectionQueue();
  const events = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const first = queue.run(async (current) => {
    events.push("start A");
    await gate;
    events.push("end A");
    if (current()) events.push("save A");
  });
  await Promise.resolve();
  const last = queue.run(async (current) => {
    events.push("start B");
    if (current()) events.push("save B");
  });
  release();
  await Promise.all([first, last]);
  assert.deepEqual(events, ["start A", "end A", "start B", "save B"]);
});
test("logout invalidates pending writes and a failure never blocks the queue", async () => {
  const queue = sellerSelectionQueue();
  await assert.rejects(
    queue.run(async () => {
      throw new Error("offline");
    }),
  );
  let saved = false;
  const task = queue.run(async (current) => {
    await Promise.resolve();
    saved = current();
  });
  await Promise.resolve();
  await queue.cancel();
  await task;
  assert.equal(saved, false);
});
