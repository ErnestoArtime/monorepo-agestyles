import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { requirement, validRequirements } from "../../packages/app-updates/src/requirements.ts";
import { pilot } from "./pilot.mjs";
import { loadRelease, promote, publish, rollback } from "./releases.mjs";

// Exercise the operator, HTTP façade and actual JS decision. No Expo runtime or Android UI here.
for (const app of ["buyer", "business"]) {
  test(app + ": mínimo, desconexión, retirada y recuperación firmada", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "ag117-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "data");
    const folder = join(root, app);
    mkdirSync(folder, { recursive: true });
    const runtime = randomBytes(20).toString("hex");
    const token = randomBytes(32).toString("hex");
    const json = (file, obj) => writeFileSync(file, JSON.stringify(obj));
    json(join(folder, "access.json"), {
      readHash: createHash("sha256").update(token).digest("hex"),
    });
    json(join(folder, "config.json"), { revision: 1, notice: "Ensayo", otaEnabled: true });
    json(join(dir, "metadata.json"), {
      fileMetadata: { android: { bundle: "bundle.hbc", assets: [] } },
    });
    const pem = join(dir, "fixture.pem");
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
        "/CN=fixture",
        "-keyout",
        pem,
        "-out",
        join(folder, "certificate.pem"),
      ],
      { stdio: "ignore" },
    );
    const key = readFileSync(pem);
    const release = () => loadRelease(root, app, runtime, "pilot", true).manifest;
    const stage = (value) => {
      writeFileSync(join(dir, "bundle.hbc"), value);
      return publish({
        app,
        runtime,
        channel: "preview",
        origin: "https://fixture.invalid",
        pilotAccess: token,
        dir,
        root,
        key,
      });
    };
    const operator = (...args) =>
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../tools/scripts/updates-required.mjs", import.meta.url)),
          app,
          ...args,
        ],
        { env: { UPDATES_ROOT: root }, stdio: "pipe" },
      );
    const start = async () => {
      const http = pilot(root).listen(0, "127.0.0.1");
      t.after(() => http.close());
      await once(http, "listening");
      return {
        url: "http://127.0.0.1:" + http.address().port + "/pilot/" + token + "/" + app + "/config",
        http,
      };
    };
    const { url, http } = await start();
    const previousId = stage("stable");
    promote(root, app, runtime, previousId);
    const previous = release();
    const currentId = stage("candidate");
    assert.throws(() => operator("ota", runtime, currentId, "--apply"));
    promote(root, app, runtime, currentId);
    const current = release();
    assert.notEqual(current.launchAsset.hash, previous.launchAsset.hash);
    operator("ota", runtime, currentId);
    assert.equal((await (await fetch(url)).json()).revision, 1);
    operator("ota", runtime, currentId, "--apply");
    const response = await fetch(url);
    const tag = response.headers.get("etag");
    assert.ok(tag);
    const headers = { "If-None-Match": tag };
    const cached = await response.json();
    assert.equal(cached.appId, app);
    assert.equal(cached.revision, 2);
    assert.ok(validRequirements(cached.required, true));
    const embedded = { runtime, embedded: true, date: null };
    const decision = (policy, info) => requirement(policy.required, "15", info);
    assert.equal(decision(cached, embedded).kind, "ota");
    assert.equal(decision(cached, { ...embedded, runtime: "b".repeat(64) }), null);
    assert.equal(
      decision(cached, { runtime, embedded: false, date: new Date(current.createdAt) }),
      null,
    );
    assert.equal((await fetch(url, { headers })).status, 304);

    await new Promise((resolve) => http.close(resolve));
    operator("clear", "ota", "--apply");
    await assert.rejects(fetch(url, { headers }), /fetch failed/);
    assert.equal(decision(cached, embedded).kind, "ota");
    const online = await start();
    const fresh = await fetch(online.url, { headers });
    assert.equal(fresh.status, 200);
    assert.notEqual(fresh.headers.get("etag"), tag);
    const cleared = await fresh.json();
    assert.equal(cleared.revision, cached.revision + 1);
    assert.equal(cleared.notice, "Ensayo");
    assert.equal(decision(cleared, embedded), null);

    const restoredId = rollback(root, app, runtime, "pilot", previousId, key);
    const restored = release();
    assert.equal(restored.id, restoredId);
    assert.notEqual(restored.id, previousId);
    assert.notEqual(restored.id, currentId);
    assert.equal(restored.launchAsset.hash, previous.launchAsset.hash);
    assert.ok(restored.createdAt > current.createdAt);
    assert.equal(
      decision(cached, { runtime, embedded: false, date: new Date(restored.createdAt) }),
      null,
    );
    assert.throws(() => operator("ota", runtime, currentId, "--apply"));
    assert.deepEqual(await (await fetch(online.url)).json(), cleared);
  });
}
