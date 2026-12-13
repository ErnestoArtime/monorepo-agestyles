import assert from "node:assert/strict";
import test from "node:test";
import { createSharedPulse } from "../src/shared-pulse.ts";

test("five four-block rows share one animation, including list recycling", () => {
  let starts = 0;
  let stops = 0;
  const acquire = createSharedPulse(() => {
    starts++;
    return () => stops++;
  });
  const cleanups = Array.from({ length: 20 }, acquire);
  const replacement = acquire();
  cleanups.reverse().forEach((release) => release());
  cleanups[0]();
  assert.deepEqual([starts, stops], [1, 0]);
  replacement();
  assert.deepEqual([starts, stops], [1, 1]);
  const next = acquire();
  replacement();
  assert.deepEqual([starts, stops], [2, 1]);
  next();
  assert.deepEqual([starts, stops], [2, 2]);
});

test("a failed start does not strand later subscribers", () => {
  let attempts = 0;
  let stops = 0;
  const acquire = createSharedPulse(() => {
    if (++attempts === 1) throw new Error("driver unavailable");
    return () => stops++;
  });
  assert.throws(acquire, /driver unavailable/);
  acquire()();
  assert.equal(stops, 1);
});
