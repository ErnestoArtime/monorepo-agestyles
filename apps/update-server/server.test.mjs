import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { server } from "./server.mjs";
import { compress, digest, publish, loadRelease, promote, rollback } from "./releases.mjs";
import { get as httpGet } from "node:http";
import { brotliDecompressSync } from "node:zlib";

test("Aislamiento, firma, integridad, caché y restauración del piloto", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ag95-"));
  const root = join(dir, "data");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const app of ["buyer", "business"]) {
    mkdirSync(join(root, app), { recursive: true });
    execFileSync(
      "openssl",
      [
        "req",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-x509",
        "-days",
        "1",
        "-subj",
        "/CN=" + app,
        "-keyout",
        join(dir, app + ".pem"),
        "-out",
        join(root, app, "certificate.pem"),
      ],
      { stdio: "ignore" },
    );
  }
  const runtime = "a".repeat(40);
  const options = {
    app: "buyer",
    runtime,
    channel: "preview",
    origin: "https://updates.invalid",
    dir,
    root,
    key: readFileSync(join(dir, "buyer.pem")),
  };
  writeFileSync(
    join(dir, "metadata.json"),
    JSON.stringify({
      fileMetadata: { android: { bundle: "bundle.hbc", assets: [{ path: "image", ext: "png" }] } },
    }),
  );
  writeFileSync(join(dir, "bundle.hbc"), "test");
  assert.throws(() => publish(options), /ENOENT/);
  writeFileSync(join(dir, "image"), "test image");
  const id = publish(options);
  assert.throws(() => publish({ ...options, app: "business" }), /Certificado/);
  const http = server(root).listen(0, "127.0.0.1");
  t.after(() => http.close());
  await once(http, "listening");
  const get = (path = "/buyer/manifest", headers = {}) =>
    fetch("http://127.0.0.1:" + http.address().port + path, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "android",
        "expo-runtime-version": runtime,
        "expo-channel-name": "preview",
        ...headers,
      },
    });
  const res = await get();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.ok(res.headers.get("expo-signature"));
  const manifest = await res.json();
  assert.equal(manifest.id, id);
  assert.equal(manifest.launchAsset.fileExtension, ".bundle");
  assert.match(manifest.assets[0].key, /^[a-f0-9]{32}$/);
  const multipart = await get(undefined, { accept: "multipart/mixed" });
  assert.match(await multipart.text(), /expo-signature: sig=/);
  assert.equal((await get("/business/manifest")).status, 204);
  assert.equal((await get(undefined, { "expo-channel-name": "pilot" })).status, 204);
  assert.equal((await get(undefined, { "expo-platform": "ios" })).status, 400);
  assert.equal((await get(undefined, { "expo-runtime-version": "b".repeat(40) })).status, 204);
  assert.equal((await get(undefined, { "expo-current-update-id": id })).status, 204);
  const path = new URL(manifest.launchAsset.url).pathname;
  assert.equal(await (await get(path)).text(), "test");
  cpSync(root, join(dir, "snapshot"), { recursive: true });
  writeFileSync(join(root, path), "corrupt");
  assert.equal((await get(path)).status, 503);
  assert.equal((await get()).status, 503);
  cpSync(join(dir, "snapshot"), root, { recursive: true });
  assert.equal(loadRelease(root, "buyer", runtime, "preview", true).manifest.id, id);
  assert.throws(() => promote(root, "buyer", runtime, "wrong"));
  promote(root, "buyer", runtime, id);
  assert.equal(loadRelease(root, "buyer", runtime, "pilot").body, JSON.stringify(manifest));
  const restored = rollback(root, "buyer", runtime, "preview", id, options.key);
  assert.notEqual(restored, id);
  const replay = loadRelease(root, "buyer", runtime, "preview", true);
  assert.equal(replay.manifest.launchAsset.hash, manifest.launchAsset.hash);
  assert.ok(replay.manifest.createdAt > manifest.createdAt);
  const pointer = join(root, "buyer", runtime, "preview.json");
  writeFileSync(pointer, readFileSync(pointer, "utf8").replace(restored, "tampered"));
  assert.equal((await get()).status, 503);
});

test("El programa de una actualización se sirve comprimido solo a quien lo admite", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag239-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "business", "assets"), { recursive: true });
  const bytes = Buffer.from("AgeStyles ".repeat(5_000));
  const hash = digest(bytes);
  const path = join(root, "business", "assets", hash);
  writeFileSync(path, bytes);
  const http = server(root).listen(0, "127.0.0.1");
  t.after(() => http.close());
  await once(http, "listening");
  const get = async (encoding) => {
    const request = httpGet({
      port: http.address().port,
      path: `/business/assets/${hash}`,
      headers: encoding ? { "accept-encoding": encoding } : {},
    });
    const [response] = await once(request, "response");
    const chunks = [];
    for await (const chunk of response) chunks.push(chunk);
    return [response.headers["content-encoding"], Buffer.concat(chunks)];
  };
  // Published before AG-239: there is no copy yet.
  assert.deepEqual(await get("br,gzip"), [undefined, bytes]);
  const { compressed } = compress(root, "business", hash);
  const [encoding, small] = await get("br,gzip");
  assert.equal(encoding, "br");
  assert.equal(small.length, compressed);
  assert.deepEqual(brotliDecompressSync(small), bytes);
  assert.deepEqual(await get("gzip"), [undefined, bytes]);
  assert.deepEqual(await get(), [undefined, bytes]);
  assert.throws(() => compress(root, "business", "../certificate.pem"), /inválido/);
  writeFileSync(path, "otra cosa");
  assert.throws(() => compress(root, "business", hash), /dañado/);
});
