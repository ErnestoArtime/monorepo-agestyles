import assert from "node:assert/strict";
import test from "node:test";
import { createPendingReturnStore } from "../lib/admin-return-pending-store.ts";

const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const scope = "admin:order";

function fixture() {
  const keys = new Map();
  return {
    keys,
    storage: {
      getAllKeys: async () => [...keys.keys()],
      setItem: async (key, value) => void keys.set(key, value),
      removeItem: async (key) => void keys.delete(key),
    },
  };
}

test("a second tab cannot erase the reference whose response was lost", async () => {
  const { keys, storage } = fixture();
  const tabA = createPendingReturnStore(storage);
  const tabB = createPendingReturnStore(storage);
  assert.deepEqual(await tabA.loadPendingReturns(scope), []);
  assert.deepEqual(await tabB.loadPendingReturns(scope), []);
  await tabA.savePendingReturn(scope, a);
  await tabB.savePendingReturn(scope, b);
  await tabB.clearPendingReturn(scope, b);
  const reopened = createPendingReturnStore(storage);
  assert.deepEqual(await reopened.loadPendingReturns(scope), [a]);
  assert.deepEqual([...keys.values()], ["1"]);
});

test("a delayed cleanup removes only its exact reference", async () => {
  const { storage } = fixture();
  let release;
  const paused = new Promise((resolve) => {
    release = resolve;
  });
  const tabA = createPendingReturnStore({
    ...storage,
    async removeItem(key) {
      await paused;
      await storage.removeItem(key);
    },
  });
  const tabB = createPendingReturnStore(storage);
  await tabA.savePendingReturn(scope, a);
  const cleanup = tabA.clearPendingReturn(scope, a);
  await tabB.savePendingReturn(scope, b);
  await tabB.savePendingReturn(scope + ":other", a);
  release();
  await cleanup;
  assert.deepEqual(await tabB.loadPendingReturns(scope), [b]);
  assert.deepEqual(await tabA.loadPendingReturns(scope + ":other"), [a]);
});
