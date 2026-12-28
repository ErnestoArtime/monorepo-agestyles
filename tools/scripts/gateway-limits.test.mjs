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

for (const [name, path] of [
  ["buyer-lab", "/store/regions"],
  ["seller-lab", "/vendor/agestyles/plan"],
  ["admin", "/admin/users/me"],
]) {
  test(`${name}: una sesión no gasta el límite de otra con la misma dirección`, async (t) => {
    const upstream = createServer((_, res) => res.end("{}"));
    const upstreamPort = await listen(upstream);
    const reserve = createServer();
    const port = await listen(reserve);
    await new Promise((resolve) => reserve.close(resolve));
    const proc = spawn(
      process.execPath,
      [fileURLToPath(new URL(`./${name}-gateway.mjs`, import.meta.url))],
      {
        env: {
          GATEWAY_PREFIX: "/n",
          GATEWAY_PORT: String(port),
          UPSTREAM_PORT: String(upstreamPort),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    t.after(async () => {
      upstream.closeAllConnections();
      upstream.close();
      const exit = once(proc, "exit");
      proc.kill();
      await exit;
    });
    let log = "";
    proc.stderr.on("data", (chunk) => (log += chunk));
    await once(proc.stdout, "data");
    const ask = async (count, ip, session) => {
      const answers = {};
      for (let sent = 0; sent < count; sent += 50) {
        const batch = Array.from({ length: Math.min(50, count - sent) }, async () => {
          const response = await fetch(`http://127.0.0.1:${port}/n${path}`, {
            headers: {
              "cf-connecting-ip": ip,
              ...(session ? { authorization: `Bearer ${session.repeat(40)}` } : {}),
            },
          });
          await response.arrayBuffer();
          answers[response.status] = (answers[response.status] ?? 0) + 1;
          if (response.status === 429) assert.equal(response.headers.get("retry-after"), "60");
        });
        await Promise.all(batch);
      }
      return answers;
    };
    assert.deepEqual(await ask(310, "203.0.113.1", "a"), { 200: 300, 429: 10 });
    assert.deepEqual(await ask(300, "203.0.113.1", "b"), { 200: 300 });
    // Visitors without a session share the address; what session «a» was refused does not count.
    assert.deepEqual(await ask(2_410, "203.0.113.1"), { 200: 2_400, 429: 10 });
    assert.deepEqual(await ask(1, "203.0.113.2", "a"), { 200: 1 });
    const events = log.split("\n").filter((line) => line.includes("rate_limited"));
    assert.deepEqual(
      events.map((line) => JSON.parse(line).by),
      ["session", "address"],
    );
    assert.ok(!log.includes("aaaa"), "la sesión no se escribe en el registro");
  });
}
