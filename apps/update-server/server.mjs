import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { APPS, CHANNELS, loadRelease, digest } from "./releases.mjs";

function existingFile(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function server(root) {
  return createServer((req, res) => {
    const finish = (code, data) => {
      res.statusCode = code;
      res.end(data);
    };
    res.setHeader("Cache-Control", "private, no-store");
    try {
      if (req.method !== "GET") return finish(405);
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/healthz") return finish(200, "ok");
      const match = url.pathname.match(/^\/([a-z]+)\/(manifest|assets\/([\w-]{43}))$/);
      if (!match || !APPS.includes(match[1])) return finish(404);
      const [, app, , hash] = match;
      if (hash) {
        const path = join(root, app, "assets", hash);
        const bytes = readFileSync(path);
        if (digest(bytes) !== hash) return finish(503);
        res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Vary", "Accept-Encoding");
        const small =
          /\bbr\b/.test(req.headers["accept-encoding"] ?? "") && existingFile(path + ".br");
        if (!small) return finish(200, bytes);
        // The app checks the signed hash of what comes out, so a bad copy cannot be installed.
        res.setHeader("Content-Encoding", "br");
        return finish(200, small);
      }
      const headers = req.headers;
      const runtime = headers["expo-runtime-version"];
      const channel = headers["expo-channel-name"];
      res.setHeader("expo-protocol-version", "1");
      res.setHeader("expo-sfv-version", "0");
      if (
        headers["expo-protocol-version"] !== "1" ||
        headers["expo-platform"] !== "android" ||
        !/^[a-f0-9]{40,64}$/.test(runtime) ||
        !CHANNELS.includes(channel)
      )
        return finish(400);
      const accept = headers.accept ?? "*/*";
      const multipart = accept.includes("multipart/mixed");
      if (!multipart && !/application\/(expo\+)?json|\*\/\*/.test(accept)) return finish(406);
      const release = loadRelease(root, app, runtime, channel, true);
      if (!release || release.manifest.id === headers["expo-current-update-id"]) return finish(204);
      const signature = 'sig="' + release.signature + '", keyid="main", alg="rsa-v1_5-sha256"';
      if (multipart) {
        const boundary = randomUUID();
        res.setHeader("Content-Type", "multipart/mixed; boundary=" + boundary);
        return finish(
          200,
          [
            "--" + boundary,
            'Content-Disposition: form-data; name="manifest"',
            "Content-Type: application/json",
            "expo-signature: " + signature,
            "",
            release.body,
            "--" + boundary + "--",
            "",
          ].join("\r\n"),
        );
      }
      res.setHeader(
        "Content-Type",
        accept.includes("application/expo+json") ? "application/expo+json" : "application/json",
      );
      res.setHeader("expo-signature", signature);
      return finish(200, release.body);
    } catch (error) {
      finish(error.code === "ENOENT" ? 404 : 503);
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  server(process.env.UPDATES_ROOT ?? "/data").listen(Number(process.env.PORT ?? 8080), "127.0.0.1");
