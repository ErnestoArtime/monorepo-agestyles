import assert from "node:assert/strict";
import { test } from "node:test";
import { createCartQueue, keepLineOrder } from "../src/lib/cart-queue.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

test("several clicks on a line are one request with the last quantity", async () => {
  const sent: number[] = [];
  const queue = createCartQueue(tick);
  await Promise.all(
    [2, 3, 4].map((quantity) => queue.change("a", async () => void sent.push(quantity), 400)),
  );
  assert.deepEqual(sent, [4]);
});

test("a change waits for the one before, also of another line, and never overlaps it", async () => {
  const log: string[] = [];
  let open = 0;
  const send = (name: string) => async () => {
    open += 1;
    assert.equal(open, 1);
    await tick();
    log.push(name);
    open -= 1;
  };
  const queue = createCartQueue(tick);
  const first = queue.change("a", send("a2"));
  const other = queue.change("b", send("b5"));
  await first;
  await Promise.all([other, queue.change("a", send("a3"))]);
  assert.deepEqual(log, ["a2", "b5", "a3"]);
});

test("a failed change is told and does not stop the next one", async () => {
  const queue = createCartQueue(tick);
  const failed = queue.change("a", async () => Promise.reject(new Error("409")));
  const sent: number[] = [];
  const next = queue.change("b", async () => void sent.push(1));
  await assert.rejects(failed, /409/);
  await next;
  assert.deepEqual(sent, [1]);
});

test("a removed line forgets the quantity still to be sent", async () => {
  const log: string[] = [];
  const queue = createCartQueue(tick);
  await Promise.all([
    queue.change("a", async () => void log.push("quantity"), 400),
    queue.remove("a", async () => void log.push("removed")),
  ]);
  assert.deepEqual(log, ["removed"]);
});

test("lines keep their place on screen and new ones go to the end", () => {
  const lines = [{ id: "b" }, { id: "new" }, { id: "c" }, { id: "a" }];
  const ids = (before: string[]) => keepLineOrder(lines, before).map(({ id }) => id);
  assert.deepEqual(ids(["a", "b", "c"]), ["a", "b", "c", "new"]);
  assert.deepEqual(ids([]), ["b", "new", "c", "a"]);
});
