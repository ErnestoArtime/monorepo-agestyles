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

test("admin gateway: las devoluciones se consultan y se registran; lo demás sigue cerrado", async (t) => {
  const calls = [];
  const upstream = createServer((req, res) => {
    calls.push(`${req.method} ${req.url} ${req.headers.authorization ?? "-"}`);
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      res.end("{}");
    });
  });
  const upstreamPort = await listen(upstream);
  const reserve = createServer();
  const port = await listen(reserve);
  await new Promise((resolve) => reserve.close(resolve));
  const origin = "https://negocio.example.test";
  const proc = spawn(
    process.execPath,
    [fileURLToPath(new URL("./admin-gateway.mjs", import.meta.url))],
    {
      env: {
        GATEWAY_PREFIX: "/admin-app",
        GATEWAY_PORT: String(port),
        UPSTREAM_PORT: String(upstreamPort),
        ALLOWED_ORIGINS: origin,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    upstream.closeAllConnections();
    upstream.close();
    if (proc.exitCode === null) {
      const exit = once(proc, "exit");
      proc.kill();
      await exit;
    }
  });
  await once(proc.stdout, "data");
  const path = "/admin/agestyles/orders/order_01ABC/returns";
  const request = (method, target = path, headers = {}) =>
    fetch(`http://127.0.0.1:${port}/admin-app${target}`, {
      method,
      headers: { origin, authorization: "Bearer ensayo", ...headers },
      ...(method === "POST" ? { body: "{}" } : {}),
    });

  const preflight = await request("OPTIONS", path, { "access-control-request-method": "POST" });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
  for (const method of ["GET", "POST"]) assert.equal((await request(method)).status, 200, method);
  assert.deepEqual(calls, [`GET ${path} Bearer ensayo`, `POST ${path} Bearer ensayo`]);

  assert.equal((await request("DELETE")).status, 404);
  assert.equal((await request("POST", "/admin/returns")).status, 404);
  assert.equal((await request("POST", path + "/x")).status, 404);
  assert.equal((await request("GET", path, { origin: "https://otra.test" })).status, 403);
  assert.equal(calls.length, 2, "nada de lo rechazado llega a la API");

  // Leer un catálogo (AG-228): acepta un archivo de hasta 10 MB, y solo en su ruta.
  const send = (target, size) =>
    fetch(`http://127.0.0.1:${port}/admin-app${target}`, {
      method: "POST",
      headers: { origin, "content-type": "application/pdf" },
      body: Buffer.alloc(size),
    });
  const reader = "/admin/agestyles/catalog-reader";
  assert.equal((await send(reader, 9 * 1024 * 1024)).status, 200);
  assert.equal((await send(reader, 1)).status, 200);
  assert.equal((await request("GET", reader)).status, 404);
  assert.equal((await send(path, 70_000).catch(() => ({ status: 413 }))).status, 413);
  assert.equal(
    (await send(reader, 10 * 1024 * 1024 + 1).catch(() => ({ status: 413 }))).status,
    413,
  );
  assert.equal(calls.length, 4);
});
