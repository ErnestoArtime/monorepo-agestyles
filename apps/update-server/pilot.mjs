import { createReadStream, readFileSync, statSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { APPS, PUBLIC_APPS } from "./releases.mjs";
import { server } from "./server.mjs";

function matches(token, expected) {
  const hash = createHash("sha256").update(token).digest();
  return (
    typeof expected === "string" &&
    /^[a-f0-9]{64}$/.test(expected) &&
    timingSafeEqual(hash, Buffer.from(expected, "hex"))
  );
}

function download(req, res, file) {
  const { size } = statSync(file);
  const range = req.headers.range;
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = Number(match?.[1] ?? 0);
  const end = match?.[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (range && (!match || start > end)) {
    res.writeHead(416, { "Content-Range": "bytes */" + size });
    return res.end();
  }
  res.setHeader("Content-Type", "application/vnd.android.package-archive");
  res.setHeader("Content-Length", end - start + 1);
  res.setHeader("Accept-Ranges", "bytes");
  if (range) {
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(file, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

// Only this façade is reachable from the tunnel. All writes stay local. Public apps use
// /<app>/… on the production channel; the rest need their private access under /pilot/.
export function pilot(root) {
  const updates = server(root);
  return createServer((req, res) => {
    const reject = () => {
      res.writeHead(404);
      res.end();
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (req.method !== "GET" && req.method !== "HEAD") return reject();
      if (req.url === "/healthz") return res.end("ok");
      const apk = req.url.match(/^\/download\/([a-f0-9]{48})\/([a-z]+)\.apk$/);
      const queryAt = req.url.indexOf("?");
      const path = queryAt < 0 ? req.url : req.url.slice(0, queryAt);
      const route = path.match(
        /^\/pilot\/([a-f0-9]{64})\/([a-z]+)\/(config|manifest|assets\/[\w-]{43})$/,
      );
      const open = path.match(/^\/([a-z]+)\/(config|manifest|assets\/[\w-]{43})$/);
      if (!apk && !route && !open) return reject();
      const [, token, app, resource] = apk ?? route ?? [open[0], null, open[1], open[2]];
      if (!(open ? PUBLIC_APPS : APPS).includes(app)) return reject();
      const channel = open ? "production" : "pilot";
      if (queryAt >= 0) {
        const params = new URLSearchParams(req.url.slice(queryAt + 1));
        if (
          resource !== "config" ||
          params.size !== 3 ||
          params.get("appId") !== app ||
          params.get("schemaVersion") !== "1" ||
          params.get("platform") !== "android"
        )
          return reject();
      }
      const dir = join(root, app);
      const access = open ? null : JSON.parse(readFileSync(join(dir, "access.json"), "utf8"));
      if (apk) {
        if (!matches(token, access.downloadHash) || !(Date.now() < access.expiresAt))
          return reject();
        return download(req, res, join(dir, "pilot.apk"));
      }
      if ((!open && !matches(token, access.readHash)) || req.method !== "GET") return reject();
      // Never log URLs, request headers, device identifiers or access tokens.
      if (resource === "manifest" || (resource === "config" && queryAt >= 0)) {
        res.once("finish", () => {
          if (res.statusCode === 304) return;
          const current = req.headers["expo-current-update-id"];
          const embedded = req.headers["expo-embedded-update-id"];
          const source = !current || !embedded ? "unknown" : current === embedded ? "apk" : "ota";
          console.info(
            channel,
            app,
            resource,
            res.statusCode,
            resource === "manifest" ? source : "",
          );
        });
      } else if (resource.startsWith("assets/") && req.headers["expo-requested-update-id"]) {
        const socket = req.socket;
        const start = socket.bytesWritten;
        res.once("close", () => {
          if (
            !res.writableFinished ||
            res.statusCode !== 200 ||
            socket.bytesWritten - start > 1000000
          )
            console.info(
              channel,
              app,
              "asset",
              res.writableFinished ? res.statusCode : "interrupted",
            );
        });
      }
      if (resource === "config") {
        const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
        if (
          !Number.isSafeInteger(config.revision) ||
          config.revision < 1 ||
          !(
            config.notice === null ||
            (typeof config.notice === "string" && config.notice.length <= 200)
          ) ||
          typeof config.otaEnabled !== "boolean"
        )
          return reject();
        const { required } = config;
        if (required !== undefined) {
          if (!required || typeof required !== "object" || Array.isArray(required)) return reject();
          const { apk, ota } = required;
          if (
            apk !== undefined &&
            (!Number.isSafeInteger(apk?.minBuild) ||
              apk.minBuild < 1 ||
              typeof apk.url !== "string" ||
              !/^https:\/\/descargas\.eav-labs\.com\/releases\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.apk$/.test(
                apk.url,
              ))
          )
            return reject();
          if (
            ota !== undefined &&
            (!config.otaEnabled ||
              typeof ota?.runtime !== "string" ||
              !/^[a-f0-9]{40,64}$/.test(ota.runtime) ||
              new Date(ota.createdAt).toISOString() !== ota.createdAt)
          )
            return reject();
        }
        const body = JSON.stringify({
          required: required && {
            apk: required.apk && { minBuild: required.apk.minBuild, url: required.apk.url },
            ota: required.ota && {
              runtime: required.ota.runtime,
              createdAt: required.ota.createdAt,
            },
          },
          appId: app,
          platform: "android",
          schemaVersion: 1,
          ttlSeconds: open ? 900 : 60,
          revision: config.revision,
          notice: config.notice,
          otaEnabled: config.otaEnabled,
        });
        const tag = '"' + createHash("sha256").update(body).digest("hex") + '"';
        res.setHeader("ETag", tag);
        if (req.headers["if-none-match"]?.replace(/^W\//, "") === tag) {
          res.statusCode = 304;
          return res.end();
        }
        res.setHeader("Content-Type", "application/json");
        return res.end(body);
      }
      if (resource === "manifest" && req.headers["expo-channel-name"] !== channel) return reject();
      req.url = "/" + app + "/" + resource;
      updates.emit("request", req, res);
    } catch {
      reject();
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  pilot(process.env.UPDATES_ROOT ?? "/data").listen(19296, "127.0.0.1");
