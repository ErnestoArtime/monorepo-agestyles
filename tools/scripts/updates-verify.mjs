import { createHash, verify, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { checkScope } from "../../apps/update-server/releases.mjs";

const [app, runtime, id] = process.argv.slice(2);
const channel = process.env.AG95_CHANNEL;
checkScope(app, runtime, channel);
const certificate = new X509Certificate(
  readFileSync(process.env["AG95_" + app.toUpperCase() + "_CERTIFICATE"]),
);
const access = process.env.AG95_PILOT_ACCESS;
const origin = process.env.AG95_UPDATES_ORIGIN;
if (access && (origin !== "https://updates.eav-labs.com" || !/^[a-f0-9]{64}$/.test(access)))
  throw Error("Origen del piloto inválido");
const prefix = access ? "/pilot/" + access : "";
if (channel === "production" && (access || origin !== "https://updates.eav-labs.com"))
  throw Error("Origen de producción inválido");
const local =
  channel === "production" || (access && channel === "pilot")
    ? origin + prefix
    : "http://127.0.0.1:19295";
const get = (path, headers) => fetch(local + path, { headers, redirect: "error" });
const headers = {
  "expo-protocol-version": "1",
  "expo-platform": "android",
  "expo-runtime-version": runtime,
  "expo-channel-name": channel,
  "expo-expect-signature": 'sig, keyid="main", alg="rsa-v1_5-sha256"',
  accept: "application/expo+json",
};
const response = await get("/" + app + "/manifest", headers);
assert.equal(response.status, 200);
const bytes = Buffer.from(await response.arrayBuffer());
const signature = response.headers.get("expo-signature")?.match(/sig="([^"]+)"/)?.[1];
assert.ok(
  signature && verify("sha256", bytes, certificate.publicKey, Buffer.from(signature, "base64")),
);
const manifest = JSON.parse(bytes);
assert.equal(manifest.id, id);
assert.equal(manifest.extra.appId, app);
assert.equal(manifest.runtimeVersion, runtime);
let total = 0;
for (const asset of [manifest.launchAsset, ...manifest.assets]) {
  const path = "/" + app + "/assets/" + asset.hash;
  assert.ok(asset.url === origin + prefix + path, "URL de recurso ajena a la aplicación");
  const result = await get(path);
  assert.equal(result.status, 200);
  const data = Buffer.from(await result.arrayBuffer());
  assert.equal(createHash("sha256").update(data).digest("base64url"), asset.hash);
  total += data.length;
}
const current = await get("/" + app + "/manifest", { ...headers, "expo-current-update-id": id });
assert.equal(current.status, 204);
console.log({ app, runtime, id, assets: manifest.assets.length, total });
