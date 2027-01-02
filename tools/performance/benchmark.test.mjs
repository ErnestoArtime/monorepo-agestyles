import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { gzipSync } from "node:zlib";
import { runRoute, localUrl, summarize } from "./benchmark.mjs";

test("mediana y p95 por rango más próximo", () => {
  assert.deepEqual(summarize([3, 1, 4, 2]), {
    n: 4,
    median: 2.5,
    p95: 4,
    min: 1,
    max: 4,
  });
  assert.equal(summarize(Array.from({ length: 20 }, (_, i) => i + 1)).p95, 19);
  assert.throws(() => summarize([]));
});

test("destino limitado a loopback literal", () => {
  assert.equal(localUrl("http://127.0.0.1:12345/health").hostname, "127.0.0.1");
  for (const url of [
    "https://127.0.0.1:12345/health",
    "http://localhost:12345/health",
    "http://tienda.eav-labs.com:12345/health",
    "http://user:password@127.0.0.1:12345/health",
    "http://127.0.0.1/health",
  ])
    assert.throws(() => localUrl(url));
});

test("HTTP sintético: primera observación, calentamiento, gzip y error sin redirección", async (t) => {
  const payload = gzipSync(JSON.stringify({ products: [{ id: "fixture" }] }));
  let calls = 0;
  const server = http.createServer((req, res) => {
    calls++;
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "https://example.com" }).end();
    } else if (req.url === "/fail") {
      res.writeHead(503).end();
    } else {
      res.writeHead(200, { "content-encoding": "gzip" }).end(payload);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const result = await runRoute({ name: "fixture", url: base + "/catalog" }, 5);
  assert.equal(calls, 8);
  assert.equal(result.samples.length, 5);
  assert.equal(result.summary.bytes.median, payload.length);
  assert.equal(result.first.encoding, "gzip");
  assert.ok(result.summary.ms.p95 >= result.summary.ms.median);
  await assert.rejects(
    runRoute({ name: "redirect", url: base + "/redirect" }, 5),
    /302/,
  );
  await assert.rejects(
    runRoute({ name: "error", url: base + "/fail" }, 5),
    /503/,
  );
  assert.equal(calls, 10);
});
