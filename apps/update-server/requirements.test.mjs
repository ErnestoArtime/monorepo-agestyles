import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import test from "node:test";
import assert from "node:assert/strict";
import { requirement, validRequirements } from "../../packages/app-updates/src/requirements.ts";

const apk = { minBuild: 15, url: "https://descargas.eav-labs.com/releases/AgeStyles-2.apk" };
const ota = { runtime: "a".repeat(40), createdAt: "2026-12-12T10:00:00.000Z" };
const running = { runtime: ota.runtime, date: new Date(ota.createdAt), embedded: false };

test("La APK mínima tiene prioridad y se compara por versionCode", () => {
  assert.equal(requirement(undefined, "1", null), null);
  assert.equal(requirement({ apk, ota }, "9", { ...running, embedded: true }).kind, "apk");
  assert.equal(requirement({ apk }, "15", null), null);
  assert.equal(requirement({ apk }, "100", null), null);
  assert.equal(requirement({ apk }, null, null).kind, "apk");
});
test("Solo bloquea la OTA anterior al mínimo del mismo runtime, incluida la integrada", () => {
  assert.equal(requirement({ ota }, "15", running), null);
  assert.equal(
    requirement({ ota }, "15", { ...running, date: new Date(+running.date + 1000) }),
    null,
  );
  const old = { ...running, date: new Date(+running.date - 1000) };
  assert.equal(requirement({ ota }, "15", old).kind, "ota");
  assert.equal(requirement({ ota }, "15", { ...running, embedded: true }).kind, "ota");
  assert.equal(requirement({ ota }, "15", { ...old, runtime: "b".repeat(40) }), null);
  assert.equal(requirement({}, "15", old), null);
});
test("Rechaza mínimos inválidos, descargas ajenas y OTA desactivada", () => {
  assert.ok(validRequirements({ apk, ota }, true));
  assert.ok(!validRequirements({ ota }, false));
  assert.ok(!validRequirements({ ota: { ...ota, createdAt: "ayer" } }, true));
  assert.ok(!validRequirements({ apk: { ...apk, minBuild: 0 } }, true));
  for (const url of [
    "https://example.org/a.apk",
    apk.url + "?next=b",
    apk.url.replace("https", "http"),
    apk.url.replace("releases/", "releases/../"),
  ]) {
    assert.ok(!validRequirements({ apk: { ...apk, url } }, true));
  }
});

test("El operador simula primero y puede retirar el mínimo sin perder la configuración", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag99-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "buyer"));
  const file = join(root, "buyer", "config.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ revision: 2, notice: "Prueba", otaEnabled: true }));
  const run = (...args) =>
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("../../tools/scripts/updates-required.mjs", import.meta.url)),
        "buyer",
        ...args,
      ],
      { env: { ...process.env, UPDATES_ROOT: root }, stdio: "pipe" },
    );
  run("apk", "15", apk.url);
  assert.equal(read().revision, 2);
  run("apk", "15", apk.url, "--apply");
  assert.deepEqual(read().required, { apk });
  assert.throws(() => run("ota", ota.runtime, "inexistente", "--apply"));
  run("clear", "apk", "--apply");
  assert.deepEqual(read(), { revision: 4, notice: "Prueba", otaEnabled: true });
});
