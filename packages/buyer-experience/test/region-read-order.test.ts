import assert from "node:assert/strict";
import { test } from "node:test";
import { createLatestRegionWrites, createRegionReadOrder } from "../src/lib/region-read-order.ts";
import { chooseRegion } from "../src/lib/region-choice.ts";

const regions = [
  { id: "r1", countries: [{ iso_2: "cu" }, { iso_2: "ca" }] },
  { id: "r2", countries: [{ iso_2: "us" }] },
];

test("startup uses saved preference or the normal default, including invalid country", () => {
  const order = createRegionReadOrder();
  for (const [savedRegion, savedCountry, expectedRegion, expectedCountry] of [
    [null, null, "r1", "cu"],
    ["r1", "ca", "r1", "ca"],
    ["missing", "us", "r1", "cu"],
    ["r2", "cu", "r2", "us"],
  ]) {
    const preference = order.preference(savedRegion, savedCountry);
    const chosen = chooseRegion(regions, preference.regionId, preference.countryCode);
    assert.equal(chosen?.region.id, expectedRegion);
    assert.equal(chosen?.countryCode, expectedCountry);
  }
});

test("explicit selection supersedes a stale storage read and newer read supersedes older read", () => {
  const order = createRegionReadOrder();
  const first = order.begin();
  const rev1 = order.select("r1", "ca");
  const rev2 = order.select("r2", "us");
  assert.equal(order.selectionChanged(first), true);
  assert.equal(order.selectionCurrent(rev1), false);
  assert.equal(order.selectionCurrent(rev2), true);
  assert.deepEqual(order.preference("r1", "cu"), { regionId: "r2", countryCode: "us" });
  const second = order.begin();
  assert.equal(order.isCurrent(first), false);
  assert.equal(order.isCurrent(second), true);
  assert.equal(order.selectionChanged(second), false);
});

test("selection writes remain ordered when an older region write is already in flight", async () => {
  const order = createRegionReadOrder();
  const enqueue = createLatestRegionWrites();
  const writes: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const r1 = order.select("r1", "cu");
  const older = enqueue(
    () => order.selectionCurrent(r1),
    async () => {
      writes.push("region:r1");
      await held;
      writes.push("country:cu");
    },
  );
  await Promise.resolve();
  const r2 = order.select("r1", "ca");
  const skipped = enqueue(
    () => order.selectionCurrent(r2),
    async () => {
      writes.push("obsolete");
    },
  );
  const r3 = order.select("r2", "us");
  const newer = enqueue(
    () => order.selectionCurrent(r3),
    async () => {
      writes.push("region:r2", "country:us");
    },
  );
  release();
  await Promise.all([older, skipped, newer]);
  assert.deepEqual(writes, ["region:r1", "country:cu", "region:r2", "country:us"]);
});

test("failed writes do not block the next cache write and stale queued writes are skipped", async () => {
  const order = createRegionReadOrder();
  const enqueue = createLatestRegionWrites();
  const first = order.begin();
  await assert.rejects(
    enqueue(
      () => order.isCurrent(first),
      async () => {
        throw Error("disk");
      },
    ),
  );
  const second = order.begin();
  let calls = 0;
  const stale = enqueue(
    () => order.isCurrent(second),
    async () => {
      calls++;
    },
  );
  const third = order.begin();
  const current = enqueue(
    () => order.isCurrent(third),
    async () => {
      calls += 10;
    },
  );
  await Promise.all([stale, current]);
  assert.equal(calls, 10);
});
