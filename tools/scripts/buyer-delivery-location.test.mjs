import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("checkout address lookup relays only the geographic query and returns public match fields", async (t) => {
  const requests = [];
  const route = createServer((req, res) => {
    requests.push({ url: req.url, headers: req.headers });
    res.setHeader("content-type", "application/json");
    const candidate = {
      label: "Galiano e/ Ánimas y Virtudes",
      area: "Centro Habana",
      street: "Galiano",
      lat: 23.13,
      lon: -82.36,
      internal: "drop",
    };
    if (req.url.includes("Vedado")) {
      const zone = {
        name: "Vedado",
        label: "Vedado · Plaza de la Revolución",
        kind: "barrio",
        precision: "zona",
        area: "Plaza de la Revolución",
        lat: 23.1363585,
        lon: -82.3879702,
      };
      res.end(
        JSON.stringify({
          places: [
            candidate,
            zone,
            { ...zone, kind: "localidad" },
            { ...zone, area: "Cotorro", name: "Vedado Cotorro", lat: 23.05 },
            { ...zone, lat: 24, name: "Fuera" },
          ],
        }),
      );
      return;
    }
    res.end(
      JSON.stringify(
        req.url.includes("reverse")
          ? { place: candidate }
          : {
              places: [
                candidate,
                { label: "Otra provincia", area: "Santa Clara", lat: 22.4, lon: -80 },
              ],
            },
      ),
    );
  });
  await new Promise((resolve, reject) => {
    route.once("error", reject);
    route.listen(3108, "127.0.0.1", resolve);
  });
  t.after(() => {
    route.closeAllConnections();
    return new Promise((resolve) => route.close(resolve));
  });
  const reserve = createServer();
  await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  const origin = "https://tienda.example.test";
  const script =
    process.env.DELIVERY_LOCATION_TEST_SCRIPT ??
    fileURLToPath(new URL("./buyer-lab-gateway.mjs", import.meta.url));
  const child = spawn(process.execPath, [script], {
    env: {
      GATEWAY_PREFIX: "",
      GATEWAY_PORT: String(port),
      UPSTREAM_PORT: "39081",
      ALLOWED_ORIGINS: origin,
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  t.after(async () => {
    if (child.exitCode !== null) return;
    const exit = once(child, "exit");
    child.kill();
    await exit;
  });
  const [ready] = await Promise.race([once(child.stdout, "data"), once(child, "exit")]);
  assert.match(String(ready), /listening/);
  const url = `http://127.0.0.1:${port}/store/agestyles/delivery-location`;
  const send = (body) =>
    fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        authorization: "Bearer fixture",
        cookie: "fixture=yes",
      },
      body: JSON.stringify(body),
    });
  assert.equal((await send({ query: "usuario@example.test" })).status, 400);
  assert.equal((await send({ point: { lat: 22.4, lng: -80 } })).status, 400);
  const suggestion = await send({ query: "Galiano", area: "Centro Habana" });
  assert.equal(suggestion.status, 200);
  assert.equal(suggestion.headers.get("cache-control"), "no-store");
  const result = await suggestion.json();
  assert.deepEqual(result.places, [
    {
      label: "Galiano e/ Ánimas y Virtudes",
      area: "Centro Habana",
      street: "Galiano",
      lat: 23.13,
      lng: -82.36,
    },
  ]);
  const reverse = await send({ point: { lat: 23.12, lng: -82.35 } });
  assert.equal(reverse.status, 200);
  assert.equal((await reverse.json()).places[0].lat, 23.12);
  const paths = requests.map(({ url }) => new URL(url, "http://localhost"));
  assert.deepEqual(
    paths.map((url) => url.pathname),
    ["/api/v1/search/suggest", "/api/v1/search/reverse"],
  );
  assert.equal(paths[0].searchParams.get("area"), "Centro Habana");
  const zones = await send({ query: "Vedado", zonesOnly: true });
  assert.deepEqual((await zones.json()).places, [
    {
      label: "Vedado · Plaza de la Revolución",
      area: "Plaza de la Revolución",
      lat: 23.1363585,
      lng: -82.3879702,
      zone: true,
    },
    {
      label: "Vedado Cotorro · Cotorro",
      area: "Cotorro",
      lat: 23.05,
      lng: -82.3879702,
      zone: true,
    },
  ]);
  assert.equal(requests.at(-1).url, "/api/v1/search/suggest?q=Vedado");
  for (const { headers } of requests) {
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.authorization, undefined);
    assert.equal(headers.origin, undefined);
  }
});
