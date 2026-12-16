import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const listen = async (server) => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
};

test("buyer chat gateway: allowlisted POST, protected payload, no-store and throttling", async (t) => {
  let calls = 0;
  const upstream = createServer((req, res) => {
    if (req.url === "/agestyles/maintenance") return res.end("{}");
    calls++;
    assert.equal(req.url, "/store/agestyles/buyer-chat");
    assert.equal(req.method, "POST");
    const body = [];
    req.on("data", (chunk) => body.push(chunk));
    req.on("end", () => {
      assert.deepEqual(JSON.parse(Buffer.concat(body).toString()), { message: "¿Hay zapatos?" });
      res.writeHead(200, {
        "content-type": "application/json",
        "cache-control": "public, max-age=30",
      });
      res.end(JSON.stringify({ answer: "Respuesta de ensayo" }));
    });
  });
  const upstreamPort = await listen(upstream);
  t.after(() => {
    upstream.closeAllConnections();
    return new Promise((resolve) => upstream.close(resolve));
  });
  const reserve = createServer();
  const gatewayPort = await listen(reserve);
  await new Promise((resolve) => reserve.close(resolve));
  const origin = "https://tienda.example.test";
  const proc = spawn(
    process.execPath,
    [fileURLToPath(new URL("./buyer-lab-gateway.mjs", import.meta.url))],
    {
      env: {
        GATEWAY_PREFIX: "",
        GATEWAY_PORT: String(gatewayPort),
        UPSTREAM_PORT: String(upstreamPort),
        ALLOWED_ORIGINS: origin,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    if (proc.exitCode !== null) return;
    const exit = once(proc, "exit");
    proc.kill();
    await exit;
  });
  const [ready] = await Promise.race([once(proc.stdout, "data"), once(proc, "exit")]);
  assert.match(String(ready), /Buyer gateway .* listening/);
  const url = `http://127.0.0.1:${gatewayPort}/store/agestyles/buyer-chat`;
  const send = (message) =>
    fetch(url, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
  const preflight = await fetch(url, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST" },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal((await fetch(url, { headers: { origin } })).status, 404);
  assert.equal((await send("a".repeat(4100))).status, 413);
  assert.equal(calls, 0);
  for (let index = 0; index < 30; index++) {
    const response = await send("¿Hay zapatos?");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    await response.json();
  }
  const limited = await send("¿Hay zapatos?");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal(calls, 30);
});
