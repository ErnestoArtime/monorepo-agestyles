import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pilot } from "./pilot.mjs";

test("El piloto separa los accesos por aplicación, canal y descarga temporal", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag95-pilot-"));
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const token = "a".repeat(64);
  const link = "b".repeat(48);
  const buyer = join(root, "buyer");
  const setExpiry = (expiresAt) =>
    writeFileSync(
      join(buyer, "access.json"),
      JSON.stringify({ readHash: hash(token), downloadHash: hash(link), expiresAt }),
    );
  mkdirSync(buyer);
  setExpiry(Date.now() + 60000);
  writeFileSync(
    join(buyer, "config.json"),
    JSON.stringify({ revision: 2, notice: "Piloto", otaEnabled: true }),
  );
  writeFileSync(join(buyer, "pilot.apk"), "test-apk");
  const http = pilot(root).listen(0, "127.0.0.1");
  t.after(() => {
    http.close();
    rmSync(root, { recursive: true, force: true });
  });
  await once(http, "listening");
  const request = (path, headers = {}) =>
    fetch("http://127.0.0.1:" + http.address().port + path, { headers });
  const prefix = "/pilot/" + token + "/buyer/";
  const android = prefix + "config?appId=buyer&schemaVersion=1&platform=android";
  const response = await request(android);
  assert.equal(response.status, 200);
  assert.equal((await request(android + "&appId=buyer")).status, 404);
  assert.equal((await request(android.replace("=buyer", "=business"))).status, 404);
  assert.equal((await request(android.replace("android", "ios"))).status, 404);
  assert.equal((await request(android.replace("=1", "=2"))).status, 404);
  assert.equal((await request(android.replace("config?", "manifest?"))).status, 404);
  assert.equal((await response.json()).notice, "Piloto");
  assert.equal(
    (await request(prefix + "config", { "If-None-Match": response.headers.get("etag") })).status,
    304,
  );
  assert.equal(
    (await request(android, { "If-None-Match": "W/" + response.headers.get("etag") })).status,
    304,
  );
  assert.equal((await request("/mustmia/config")).status, 404);
  assert.equal((await request("/pilot/" + token + "/business/config")).status, 404);
  assert.equal(
    (await request(prefix + "manifest", { "expo-channel-name": "preview" })).status,
    404,
  );
  const required = { ota: { runtime: "b".repeat(40), createdAt: "2026-12-12T10:00:00.000Z" } };
  const configure = (otaEnabled) =>
    writeFileSync(
      join(buyer, "config.json"),
      JSON.stringify({ revision: 3, notice: null, otaEnabled, required }),
    );
  configure(true);
  const updated = await request(android, { "If-None-Match": response.headers.get("etag") });
  assert.deepEqual((await updated.json()).required, required);
  configure(false);
  assert.equal((await request(android)).status, 404);
  const file = "/download/" + link + "/buyer.apk";
  const part = await request(file, { range: "bytes=1-3" });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "est");
  assert.equal((await request(file, { range: "bytes=100-" })).status, 416);
  setExpiry(Date.now() - 1000);
  assert.equal((await request(file)).status, 404);
});

test("El piloto admite must-mia con su propio acceso y rechaza apps desconocidas", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag128-pilot-"));
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const token = "c".repeat(64);
  for (const app of ["mustmia", "otra"]) {
    mkdirSync(join(root, app));
    writeFileSync(
      join(root, app, "access.json"),
      JSON.stringify({ readHash: hash(token), downloadHash: hash("d".repeat(48)), expiresAt: 0 }),
    );
    writeFileSync(
      join(root, app, "config.json"),
      JSON.stringify({ revision: 1, notice: null, otaEnabled: true }),
    );
  }
  const http = pilot(root).listen(0, "127.0.0.1");
  t.after(() => {
    http.close();
    rmSync(root, { recursive: true, force: true });
  });
  await once(http, "listening");
  const request = (path) => fetch("http://127.0.0.1:" + http.address().port + path);
  const config = (app) =>
    request(`/pilot/${token}/${app}/config?appId=${app}&schemaVersion=1&platform=android`);
  const response = await config("mustmia");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).appId, "mustmia");
  assert.equal((await config("otra")).status, 404);
  for (const app of ["cashflow", "utilitaria"]) {
    mkdirSync(join(root, app));
    writeFileSync(
      join(root, app, "access.json"),
      JSON.stringify({ readHash: hash(token), downloadHash: hash("d".repeat(48)), expiresAt: 0 }),
    );
    writeFileSync(
      join(root, app, "config.json"),
      JSON.stringify({ revision: 1, notice: null, otaEnabled: false }),
    );
    assert.equal((await (await config(app)).json()).appId, app);
  }
  assert.equal((await request(`/pilot/${"e".repeat(64)}/mustmia/config`)).status, 404);
});

test("Producción sirve sin acceso solo Tienda y Negocio, y solo su canal", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag155-production-"));
  for (const app of ["buyer", "business", "mustmia"]) {
    mkdirSync(join(root, app));
    writeFileSync(
      join(root, app, "config.json"),
      JSON.stringify({
        revision: 1,
        notice: null,
        otaEnabled: true,
        required: { apk: { minBuild: 17, url: "https://descargas.eav-labs.com/releases/a.apk" } },
      }),
    );
  }
  const http = pilot(root).listen(0, "127.0.0.1");
  t.after(() => {
    http.close();
    rmSync(root, { recursive: true, force: true });
  });
  await once(http, "listening");
  const request = (path, headers = {}) =>
    fetch("http://127.0.0.1:" + http.address().port + path, { headers });
  const config = (app) => request(`/${app}/config?appId=${app}&schemaVersion=1&platform=android`);
  for (const app of ["buyer", "business"]) {
    const body = await (await config(app)).json();
    assert.deepEqual([body.appId, body.ttlSeconds, body.required.apk.minBuild], [app, 900, 17]);
  }
  assert.equal((await config("mustmia")).status, 404);
  const manifest = (channel) =>
    request("/buyer/manifest", {
      "expo-protocol-version": "1",
      "expo-platform": "android",
      "expo-runtime-version": "a".repeat(40),
      "expo-channel-name": channel,
    });
  assert.equal((await manifest("production")).status, 204, "sin OTA publicada para esa APK");
  for (const channel of ["pilot", "preview", ""]) {
    assert.equal((await manifest(channel)).status, 404);
  }
  assert.equal((await request("/buyer/access.json")).status, 404);
  assert.equal((await request("/buyer/../mustmia/config")).status, 404);
});
