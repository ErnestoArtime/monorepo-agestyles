import assert from "node:assert/strict";
import test from "node:test";
import { animateNumber } from "../src/number-animation.ts";

function frames() {
  const pending = new Map();
  let id = 0;
  return {
    request(tick) {
      pending.set(++id, tick);
      return id;
    },
    cancel(frame) {
      pending.delete(frame);
    },
    advance(time) {
      const ready = Array.from(pending.values());
      pending.clear();
      ready.forEach((tick) => tick(time));
    },
    get size() {
      return pending.size;
    },
  };
}

test("a decimal amount moves monotonically and always finishes at the exact target", () => {
  const clock = frames();
  const values = [];
  animateNumber(
    20.17,
    47.53,
    240,
    (x) => x,
    (x) => values.push(x),
    clock,
  );
  assert.deepEqual(values, []);
  clock.advance(10);
  clock.advance(130);
  clock.advance(250);
  assert.equal(values[0], 20.17);
  assert.ok(values[1] > 20.17 && values[1] < 47.53);
  assert.equal(values.at(-1), 47.53);
  assert.equal(clock.size, 0);
});

test("cancelling halfway allows a new transition from the intervening amount", () => {
  const clock = frames();
  let displayed = 20;
  const stop = animateNumber(
    20,
    100,
    240,
    (x) => x,
    (x) => (displayed = x),
    clock,
  );
  clock.advance(0);
  clock.advance(120);
  assert.equal(displayed, 60);
  stop();
  animateNumber(
    displayed,
    10,
    240,
    (x) => x,
    (x) => (displayed = x),
    clock,
  );
  clock.advance(130);
  assert.equal(displayed, 60);
  clock.advance(370);
  assert.equal(displayed, 10);
  assert.equal(clock.size, 0);
});

test("an unavailable amount or disabled duration snaps without scheduling frames", () => {
  const clock = frames();
  const values = [];
  const put = (x) => values.push(x);
  animateNumber(NaN, 9.15, 240, (x) => x, put, clock);
  animateNumber(9.15, 0, 0, (x) => x, put, clock);
  animateNumber(0, 0, 240, (x) => x, put, clock);
  assert.deepEqual(values, [9.15, 0, 0]);
  assert.equal(clock.size, 0);
});
