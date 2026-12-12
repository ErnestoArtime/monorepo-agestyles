import test from "node:test";
import { GET } from "../commerce-api/src/api/store/agestyles/mobile-config/route.ts";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Avisos por aplicación, cambio de revisión y ETag", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag95-config-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.AG95_CONFIG_DIR = root;
  const query = { appId: "buyer", schemaVersion: "1", platform: "android" };
  const res = {
    setHeader(k, v) {
      this[k] = v;
    },
    status(n) {
      this.code = n;
      return this;
    },
    end() {
      return this.code;
    },
    json(o) {
      return o;
    },
  };
  const get = (headers = {}) => GET({ query, headers }, res);
  function update(revision, notice) {
    writeFileSync(
      root + "/buyer-android.json",
      JSON.stringify({ revision, notice, ttlSeconds: 60, otaEnabled: true }),
    );
  }
  update(1, "Primer aviso");
  assert.equal((await get()).notice, "Primer aviso");
  const headers = { "if-none-match": res.ETag };
  assert.equal(await get(headers), 304);
  update(2, "Segundo aviso");
  assert.equal((await get(headers)).notice, "Segundo aviso");
  query.appId = "business";
  await get();
  assert.equal(res.code, 503);
  query.appId = "buyer";
  query.storeId = "demo";
  await get();
  assert.equal(res.code, 400);
});
