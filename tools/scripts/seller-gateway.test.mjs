import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
};

test("seller gateway: solo los archivos del catálogo admiten 10 MB y se descargan como adjunto", async (t) => {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    let size = 0;
    for await (const chunk of req) size += chunk.length;
    calls.push([req.method, req.url, size]);
    if (req.url.startsWith("/vendor/agestyles/ai-studio/") && process.env.SLOW_GATEWAY_TEST === "1")
      await new Promise((resolve) => setTimeout(resolve, 32_500));
    res.setHeader("content-disposition", 'attachment; filename="lista.pdf"');
    res.end("%PDF-");
  });
  const upstreamPort = await listen(upstream);
  const reserve = createServer();
  const port = await listen(reserve);
  await new Promise((resolve) => reserve.close(resolve));
  const proc = spawn(
    process.execPath,
    [fileURLToPath(new URL("./seller-lab-gateway.mjs", import.meta.url))],
    {
      env: {
        GATEWAY_PREFIX: "/n",
        GATEWAY_PORT: String(port),
        UPSTREAM_PORT: String(upstreamPort),
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  t.after(async () => {
    upstream.closeAllConnections();
    upstream.close();
    const exit = once(proc, "exit");
    proc.kill();
    await exit;
  });
  await once(proc.stdout, "data");
  const MB = 1024 * 1024;
  const base = "/vendor/agestyles/catalog-requests";
  // A body refused before it is read may also end as a closed connection.
  const status = (method, path, size) =>
    fetch(`http://127.0.0.1:${port}/n${path}`, {
      method,
      ...(size ? { body: new Uint8Array(size) } : {}),
    }).then(
      (response) => response.status,
      () => 413,
    );

  assert.equal(await status("POST", `${base}/ctreq_01A/files?name=a.pdf`, 10 * MB), 200);
  assert.deepEqual(calls, [["POST", `${base}/ctreq_01A/files?name=a.pdf`, 10 * MB]]);
  assert.equal(await status("POST", `${base}/ctreq_01A/files`, 10 * MB + 1), 413);
  assert.equal(await status("POST", `${base}/ctreq_01A/reply`, MB), 413);
  assert.equal(await status("POST", base, MB), 413);
  assert.equal(await status("GET", `${base}/ctreq_01A/files`), 404);
  assert.equal(await status("POST", `${base}/ctreq_01A/products`), 404);
  assert.equal(calls.length, 1, "nada de lo rechazado llega a la API");

  const file = await fetch(`http://127.0.0.1:${port}/n${base}/ctreq_01A/files/ctfile_01B`);
  assert.equal(file.headers.get("content-disposition"), 'attachment; filename="lista.pdf"');
  assert.equal(file.headers.get("x-content-type-options"), "nosniff");
  assert.equal(file.headers.get("cache-control"), "no-store");
  assert.equal(await status("GET", "/vendor/agestyles/brands"), 200);
  assert.equal(await status("POST", "/vendor/agestyles/brands", 32), 200);
  assert.equal(await status("DELETE", "/vendor/agestyles/brands"), 404);
  assert.equal(await status("GET", "/vendor/agestyles/colors"), 200);
  assert.equal(await status("POST", "/vendor/agestyles/colors", 32), 404);
  // SLOW_GATEWAY_TEST=1 exercises the real socket deadlines against a delayed API.
  const ai = "/vendor/agestyles/ai-studio";
  assert.deepEqual(
    await Promise.all([
      status("POST", ai + "/remove-background", 32),
      status("POST", ai + "/describe", 32),
    ]),
    [200, process.env.SLOW_GATEWAY_TEST === "1" ? 502 : 200],
  );
});
