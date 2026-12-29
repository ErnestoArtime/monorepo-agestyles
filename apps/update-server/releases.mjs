import { createHash, randomUUID, sign, verify, X509Certificate } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync, renameSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

// Each app has its own certificate, access file and directory under UPDATES_ROOT.
export const APPS = ["buyer", "business", "mustmia", "cashflow", "utilitaria"];

// Served without a private access: the app itself is public. The others keep one per app.
export const PUBLIC_APPS = ["buyer", "business"];
export const CHANNELS = ["preview", "pilot", "production"];

export function checkScope(app, runtime, channel) {
  if (!APPS.includes(app) || !/^[a-f0-9]{40,64}$/.test(runtime) || !CHANNELS.includes(channel))
    throw Error("Ámbito incompatible");
}
export function digest(data) {
  return createHash("sha256").update(data).digest("base64url");
}
export function atomic(path, data) {
  const temp = path + "." + randomUUID();
  writeFileSync(temp, data, { flag: "wx" });
  renameSync(temp, path);
}
/**
 * Leaves a compressed copy next to the program of an update (AG-239): it is what a phone downloads
 * each time, and it takes a third. Made once, when publishing, because the best level is slow.
 */
export function compress(root, app, hash) {
  if (!APPS.includes(app) || !/^[\w-]{43}$/.test(hash)) throw Error("Recurso inválido");
  const path = join(root, app, "assets", hash);
  const bytes = readFileSync(path);
  if (digest(bytes) !== hash) throw Error("Recurso dañado");
  const small = brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
  if (small.length < bytes.length) atomic(path + ".br", small);
  return { full: bytes.length, compressed: small.length };
}
export function loadRelease(root, app, runtime, channel, checkAssets = false, releaseId) {
  checkScope(app, runtime, channel);
  if (releaseId !== undefined && !/^[a-f0-9-]{36}$/.test(releaseId)) throw Error("ID inválido");
  const path = join(root, app, runtime, (releaseId ?? channel) + ".json");
  let envelope;
  try {
    envelope = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const { body, signature } = envelope;
  const cert = new X509Certificate(readFileSync(join(root, app, "certificate.pem")));
  if (!verify("sha256", Buffer.from(body), cert.publicKey, Buffer.from(signature, "base64")))
    throw Error("Firma inválida");
  const manifest = JSON.parse(body);
  if (
    (releaseId && releaseId !== manifest.id) ||
    manifest.extra.appId !== app ||
    manifest.runtimeVersion !== runtime ||
    manifest.extra.platform !== "android"
  )
    throw Error("Manifiesto incompatible");
  if (checkAssets)
    for (const asset of [manifest.launchAsset, ...manifest.assets]) {
      if (
        !/^[\w-]{43}$/.test(asset.hash) ||
        digest(readFileSync(join(root, app, "assets", asset.hash))) !== asset.hash
      )
        throw Error("Recurso dañado");
    }
  return { body, signature, manifest };
}

export function publish({
  root,
  app,
  runtime,
  channel,
  origin,
  dir,
  key,
  expoClient,
  pilotAccess,
}) {
  checkScope(app, runtime, channel);
  if (new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin)
    throw Error("Origen HTTPS inválido");
  if (pilotAccess !== undefined && !/^[a-f0-9]{64}$/.test(pilotAccess))
    throw Error("Acceso de lectura inválido");
  const assetBase = pilotAccess ? origin + "/pilot/" + pilotAccess : origin;
  const base = realpathSync(dir);
  const metadata = JSON.parse(readFileSync(join(base, "metadata.json"), "utf8"));
  const android = metadata.fileMetadata.android;
  const target = join(root, app, runtime);
  mkdirSync(target, { recursive: true });
  mkdirSync(join(root, app, "assets"), { recursive: true });
  function asset(file, extension) {
    const path = realpathSync(join(base, file));
    if (!path.startsWith(base + sep)) throw Error("Ruta inválida");
    const bytes = readFileSync(path);
    if (!bytes.length) throw Error("Recurso vacío");
    const hash = digest(bytes);
    const fileExtension = extension ? "." + extension : ".bundle";
    const contentType = extension
      ? ({
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          webp: "image/webp",
          ttf: "font/ttf",
          otf: "font/otf",
        }[extension] ?? "application/octet-stream")
      : "application/javascript";
    atomic(join(root, app, "assets", hash), bytes);
    return {
      hash,
      // Expo resolves Metro assets by MD5. Integrity uses the signed SHA-256 above.
      key: createHash("md5").update(bytes).digest("hex"),
      fileExtension,
      contentType,
      url: assetBase + "/" + app + "/assets/" + hash,
    };
  }
  const manifest = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    runtimeVersion: runtime,
    launchAsset: asset(android.bundle),
    assets: android.assets.map((a) => asset(a.path, a.ext)),
    metadata: {},
    extra: { appId: app, platform: "android", expoClient },
  };
  compress(root, app, manifest.launchAsset.hash);
  const body = JSON.stringify(manifest);
  const signature = sign("sha256", Buffer.from(body), key).toString("base64");
  const cert = new X509Certificate(readFileSync(join(root, app, "certificate.pem")));
  if (
    Date.now() < Date.parse(cert.validFrom) ||
    Date.now() >= Date.parse(cert.validTo) ||
    !verify("sha256", Buffer.from(body), cert.publicKey, Buffer.from(signature, "base64"))
  )
    throw Error("Certificado incorrecto o caducado");
  return activate(root, app, runtime, channel, manifest, body, signature);
}

function activate(root, app, runtime, channel, manifest, body, signature) {
  const target = join(root, app, runtime);
  const envelope = JSON.stringify({ body, signature });
  writeFileSync(join(target, manifest.id + ".json"), envelope, { flag: "wx" });
  loadRelease(root, app, runtime, channel, true, manifest.id);
  atomic(join(target, channel + ".json"), envelope);
  return manifest.id;
}

export function promote(root, app, runtime, id, channel = "pilot") {
  if (channel !== "pilot" && !(channel === "production" && PUBLIC_APPS.includes(app)))
    throw Error("Canal de publicación incompatible");
  const release = loadRelease(root, app, runtime, "preview", true);
  if (!release || release.manifest.id !== id)
    throw Error("La versión aprobada no coincide con preview");
  atomic(
    join(root, app, runtime, channel + ".json"),
    JSON.stringify({ body: release.body, signature: release.signature }),
  );
}

export function rollback(root, app, runtime, channel, id, key) {
  const previous = loadRelease(root, app, runtime, channel, true, id);
  if (!previous) throw Error("Versión desconocida");
  const current = loadRelease(root, app, runtime, channel);
  const createdAt = new Date(
    Math.max(Date.now(), Date.parse(current?.manifest.createdAt ?? "1970-01-01") + 1),
  ).toISOString();
  const manifest = { ...previous.manifest, id: randomUUID(), createdAt };
  const body = JSON.stringify(manifest);
  const signature = sign("sha256", Buffer.from(body), key).toString("base64");
  return activate(root, app, runtime, channel, manifest, body, signature);
}
