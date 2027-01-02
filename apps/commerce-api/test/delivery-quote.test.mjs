import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteFromLocation } from "../src/lib/delivery-quote.ts";

test("an absent fixed tariff never becomes free delivery", async () => {
  const quote = (fixed_amount) =>
    quoteFromLocation({
      delivery: { by_location: { loc: { mode: "fixed", tariff: {}, origin: null } } },
      locationId: "loc",
      optionData: { fixed_amount },
      address: null,
    });
  for (const invalid of [null, undefined, "", "   ", false, -1, [], Infinity]) {
    assert.deepEqual(await quote(invalid), { ok: false, reason: "no_price" });
  }
  for (const valid of [0, "0", "2.5"]) {
    assert.deepEqual(await quote(valid), { ok: true, amount: Number(valid), detail: null });
  }
});

test("route tariffs use the local road distance, never client mileage or a straight-line fallback", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.origin, "http://127.0.0.1:3108");
    assert.equal(url.pathname, "/api/route");
    assert.equal(url.searchParams.get("mode"), "auto");
    assert.equal(url.searchParams.get("alat"), "23.1363585");
    assert.equal(url.searchParams.get("blon"), "-82.4311878");
    return Response.json({ routes: [{ km: 6.581, line: [[1, 2]] }, { km: 8 }] });
  });
  const origin = { lat: 23.1363585, lng: -82.3879702 };
  const destination = { lat: 23.1176342, lng: -82.4311878 };
  const distance = { base: 1, per_km: 0.5, max_km: 7, by_route: true };
  const input = {
    delivery: { by_location: { loc: { mode: "distance", origin, tariff: { distance } } } },
    locationId: "loc",
    address: { metadata: { location: destination, routeKm: 1 } },
  };
  const quotes = await Promise.all([quoteFromLocation(input), quoteFromLocation(input)]);
  assert.deepEqual(quotes[0], { ok: true, amount: 4.3, detail: "6,6 km por carretera" });
  assert.deepEqual(quotes[0], quotes[1]);
  assert.equal(request.mock.callCount(), 1);
  distance.max_km = 6;
  assert.deepEqual(await quoteFromLocation(input), { ok: false, reason: "too_far" });
  request.mock.mockImplementation(async () => {
    throw Error("offline");
  });
  destination.lat = 23.11;
  assert.deepEqual(await quoteFromLocation(input), { ok: false, reason: "route_unavailable" });
  request.mock.mockImplementation(async () => Response.json({ routes: [{ km: -4 }] }));
  assert.deepEqual(await quoteFromLocation(input), { ok: false, reason: "route_unavailable" });
  distance.by_route = false;
  assert.equal((await quoteFromLocation(input)).ok, true);
});

test("a router restart keeps a validated journey, never a cached price or another destination", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const route = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ routes: [{ km: 4 }] }),
  );
  route.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const distance = { by_route: true, base: 1, per_km: 1, max_km: null };
  const loc = { mode: "distance", origin: { lat: 23.1, lng: -82.3 }, tariff: { distance } };
  const location = { lat: 23.2, lng: -82.35 };
  const quote = () =>
    quoteFromLocation({
      delivery: { by_location: { loc } },
      locationId: "loc",
      address: { metadata: { location } },
    });
  assert.equal((await quote()).amount, 5);
  assert.equal(route.mock.callCount(), 2);
  route.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  now += 16 * 60000;
  distance.base = 2;
  assert.equal((await quote()).amount, 6);
  assert.equal(route.mock.callCount(), 4);
  location.lng = -82.36;
  assert.deepEqual(await quote(), { ok: false, reason: "route_unavailable" });
  location.lng = -82.35;
  now += 61 * 60000;
  assert.deepEqual(await quote(), { ok: false, reason: "route_unavailable" });
  route.mock.mockImplementation(async () => Response.json({ routes: [{ km: 5 }] }));
  assert.equal((await quote()).amount, 7);
  now += 16 * 60000;
  route.mock.mockImplementation(async () => new Response(null, { status: 422 }));
  assert.deepEqual(await quote(), { ok: false, reason: "route_unavailable" });
});
