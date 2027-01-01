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

  // Reviews (AG-224): the administration's own routes, never Mercur's.
  const reviews = "/admin/agestyles/reviews";
  assert.equal((await request("GET", `${reviews}?filter=reported`)).status, 200);
  assert.equal((await request("POST", `${reviews}/rev_01ABC`)).status, 200);
  assert.equal((await request("DELETE", `${reviews}/rev_01ABC`)).status, 404);
  assert.equal((await request("GET", "/admin/reviews")).status, 404);
  calls.length = 2;

  assert.equal((await request("DELETE")).status, 404);
  assert.equal((await request("POST", "/admin/returns")).status, 404);
  assert.equal((await request("POST", path + "/x")).status, 404);
  assert.equal((await request("GET", path, { origin: "https://otra.test" })).status, 403);
  assert.equal(calls.length, 2, "nada de lo rechazado llega a la API");

  // Codificadores (AG-243): se borra por las rutas que comprueban el uso, nunca por las de Mercur.
  const list = "/admin/agestyles/codifiers/attributes/pattr_01A";
  for (const [method, target, status] of [
    ["GET", list, 200],
    ["DELETE", list, 200],
    ["POST", `${list}/values/pattrval_01B`, 200],
    ["DELETE", `${list}/values/pattrval_01B`, 200],
    ["GET", `${list}/values/pattrval_01B`, 404],
    ["DELETE", "/admin/catalog-families/cafam_01A", 200],
    ["DELETE", "/admin/catalog-families", 404],
    ["DELETE", "/admin/product-attributes/pattr_01A", 404],
    // AG-254: pedidos y productos de todas las tiendas, solo lo que la Administración usa.
    ["GET", "/admin/agestyles/pending", 200],
    ["GET", "/admin/agestyles/activity?area=orders", 200],
    ["POST", "/admin/agestyles/activity", 404],
    ["GET", "/admin/agestyles/orders?tienda=sel_01A", 200],
    ["GET", "/admin/agestyles/orders/export", 200],
    ["POST", "/admin/agestyles/orders/order_01A/cancel", 200],
    ["GET", "/admin/agestyles/orders/order_01A/cancel", 404],
    ["POST", "/admin/agestyles/orders/order_01A/void-payment", 200],
    ["GET", "/admin/agestyles/orders/order_01A/note", 200],
    ["GET", "/admin/agestyles/products", 200],
    ["POST", "/admin/agestyles/products/prod_01A/withdraw", 200],
    ["DELETE", "/admin/agestyles/products/prod_01A", 404],
    ["GET", "/admin/products", 404],
    ["POST", "/admin/orders/order_01A/cancel", 404],
    ["POST", "/admin/agestyles/codifiers/categories/pcat_01A/move", 200],
    ["POST", "/admin/agestyles/codifiers/order", 200],
    // Decidir un cambio, solo por la ruta que anota la baja de existencias.
    ["GET", "/admin/product-changes", 200],
    ["POST", "/admin/product-changes/prodch_01A/confirm", 404],
    ["DELETE", "/admin/product-attributes/pattr_01A/values/pattrval_01B", 404],
  ])
    assert.equal((await request(method, target)).status, status, `${method} ${target}`);
  calls.length = 2;

  // Leer con IA un archivo de una solicitud (AG-228): sin cuerpo, el archivo ya está en el servidor.
  const reader = "/admin/agestyles/catalog-requests/ctreq_01A/files/ctfile_01B/read";
  assert.equal((await request("POST", reader)).status, 200);
  assert.equal((await request("GET", reader)).status, 404);
  const large = await fetch(`http://127.0.0.1:${port}/admin-app${reader}`, {
    method: "POST",
    headers: { origin, "content-type": "application/pdf" },
    body: Buffer.alloc(70_000),
  }).catch(() => ({ status: 413 }));
  assert.equal(large.status, 413);
  assert.equal(calls.length, 3);
});

test("Publicador exige una sesión de administrador autorizada y sustituye su token", async (t) => {
  const token = "a".repeat(64),
    received = [];
  const admin = createServer((req, res) => {
    assert.equal(req.url, "/admin/users/me");
    if (req.headers.authorization === "Bearer expired") {
      res.writeHead(401);
      return res.end();
    }
    res.end(
      JSON.stringify({
        user: { id: req.headers.authorization === "Bearer approved" ? "user_1" : "user_2" },
      }),
    );
  });
  const publisher = createServer(async (req, res) => {
    assert.equal(req.url, "/api/v1/agestyles/schedule");
    assert.equal(req.headers.authorization, "Bearer " + token);
    let body = "";
    for await (const chunk of req) body += chunk;
    received.push(body);
    res.end(JSON.stringify({ planned: 1 }));
  });
  const reserve = createServer(),
    port = await listen(reserve);
  await new Promise((r) => reserve.close(r));
  const proc = spawn(
    process.execPath,
    [fileURLToPath(new URL("./admin-gateway.mjs", import.meta.url))],
    {
      env: {
        GATEWAY_PORT: String(port),
        UPSTREAM_PORT: String(await listen(admin)),
        PUBLISHER_PORT: String(await listen(publisher)),
        PUBLISHER_GRANTS: "user_1:" + token,
      },
    },
  );
  t.after(() => {
    proc.kill();
    admin.close();
    publisher.close();
  });
  await once(proc.stdout, "data");
  const call = (session, path = "", method = "GET") =>
    fetch("http://127.0.0.1:" + port + "/admin-app/admin/agestyles/publisher" + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(session ? { authorization: "Bearer " + session } : {}),
      },
      body: method === "POST" ? "{}" : undefined,
    });
  assert.equal((await call("")).status, 401);
  assert.equal((await call("expired")).status, 401);
  assert.equal((await call("other")).status, 403);
  assert.equal((await call("other", "", "POST")).status, 403);
  assert.deepEqual(await (await call("other", "/access")).json(), { enabled: false });
  assert.deepEqual(await (await call("approved", "/access")).json(), { enabled: true });
  assert.equal((await call("approved", "/access", "POST")).status, 404);
  assert.equal((await call("approved", "/bad")).status, 404);
  assert.equal((await call("approved")).status, 200);
  assert.equal((await call("approved", "", "POST")).status, 200);
  assert.deepEqual(received, ["", "{}"]);
});
