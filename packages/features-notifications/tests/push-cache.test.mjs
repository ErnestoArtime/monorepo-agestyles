import test from "node:test";
import assert from "node:assert/strict";
import { configurePushStorage, resolveExpoToken } from "../src/push-cache.ts";

test("Reutiliza el registro de Expo solo para el mismo proyecto y token Android vigente", async () => {
  const values = new Map();
  configurePushStorage({
    async getItemAsync(key) {
      return values.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      values.set(key, value);
    },
  });
  let calls = 0;
  const register = () => Promise.resolve("test-" + ++calls);
  const offline = async () => {
    throw Error("offline");
  };
  assert.equal(await resolveExpoToken("a", "android", register), "test-1");
  assert.equal(await resolveExpoToken("a", "android", offline), "test-1");
  await assert.rejects(resolveExpoToken("b", "android", offline), /offline/);
  assert.equal(await resolveExpoToken("a", "rotated", register), "test-2");
  const key = [...values.keys()][0];
  values.set(key, JSON.stringify({ ...JSON.parse(values.get(key)), at: 0 }));
  await assert.rejects(resolveExpoToken("a", "rotated", offline), /offline/);
  values.set(key, "{");
  assert.equal(await resolveExpoToken("a", "rotated", register), "test-3");
});
