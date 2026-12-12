import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const [base, target] = process.argv.slice(2).map((p) => resolve(p));
function inspect(path) {
  const badging = execFileSync("aapt", ["dump", "badging", path], { encoding: "utf8" });
  const signature = execFileSync(
    process.env.APK_SIGNER ?? "apksigner",
    ["verify", "--print-certs", path],
    { encoding: "utf8" },
  );
  const match = badging.match(/^package: name='([^']+)' versionCode='(\d+)'/m);
  const cert = signature.match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/);
  const abi = badging.match(/^native-code: (.+)$/m);
  assert.ok(match && cert && abi, "Faltan datos de la APK");
  return { name: match[1], code: Number(match[2]), cert: cert[1], abi: abi[1] };
}
const previous = inspect(base);
const next = inspect(target);
assert.equal(previous.name, next.name);
assert.equal(previous.cert, next.cert);
assert.equal(previous.abi, next.abi);
assert.ok(previous.code < next.code);
const dir = mkdtempSync(join(tmpdir(), "ag95-patch-"));
try {
  const patch = join(dir, "patch.zst");
  const output = join(dir, "recovered.apk");
  const from = "--patch-from=" + base;
  const start = performance.now();
  execFileSync("zstd", ["-q", "-3", "--single-thread", from, target, "-o", patch]);
  const built = performance.now();
  execFileSync("zstd", ["-qd", from, patch, "-o", output]);
  const end = performance.now();
  const bytes = readFileSync(output);
  assert.ok(bytes.equals(readFileSync(target)));
  assert.deepEqual(inspect(output), next);
  console.log(
    JSON.stringify({
      app: next.name,
      from: previous.code,
      to: next.code,
      bytes: bytes.length,
      patch: statSync(patch).size,
      buildMs: Math.round(built - start),
      restoreMs: Math.round(end - built),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    }),
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
