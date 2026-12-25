import assert from "node:assert/strict";
import test from "node:test";
import {
  SHARED_PHOTO_NAME,
  selectedPhotoIndex,
  startPhotoTransition,
} from "../src/lib/photo-motion.ts";

const image = () =>
  ({
    isConnected: true,
    complete: true,
    naturalWidth: 300,
    style: { viewTransitionName: "old" },
  }) as unknown as HTMLImageElement;

test("retains the selected gallery photo by identity rather than index through data loading", () => {
  assert.equal(selectedPhotoIndex(["a", "b", "c"], "b"), 1);
  assert.equal(selectedPhotoIndex(["c", "a", "b"], "b"), 2);
  assert.equal(selectedPhotoIndex(["a", "c"], "b"), 0);
  assert.equal(selectedPhotoIndex([], "b"), 0);
});

test("ordinary dialog opens synchronously without motion or a usable image/API", () => {
  const source = image();
  const calls: boolean[] = [];
  const noApi = {} as Document;
  const fail = () => assert.fail("transition must not run");
  const supported = { startViewTransition: fail } as unknown as Document;
  assert.equal(
    startPhotoTransition(source, (shared) => calls.push(shared), fail, noApi, false),
    undefined,
  );
  assert.equal(
    startPhotoTransition(source, (shared) => calls.push(shared), fail, supported, true),
    undefined,
  );
  const undecoded = { ...source, complete: false } as HTMLImageElement;
  assert.equal(
    startPhotoTransition(undecoded, (shared) => calls.push(shared), fail, supported, false),
    undefined,
  );
  assert.deepEqual(calls, [false, false, false]);
  assert.equal(source.style.viewTransitionName, "old");
});

test("shared transition names only the source for the old snapshot and restores it before commit", async () => {
  const source = image();
  let callback: () => void = () => assert.fail("no snapshot callback");
  let finish: () => void = () => assert.fail("no promise");
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const fake = {
    ready: Promise.resolve(),
    finished,
  } as unknown as ViewTransition;
  const doc = {
    startViewTransition(update: () => void) {
      assert.equal(source.style.viewTransitionName, SHARED_PHOTO_NAME);
      callback = update;
      return fake;
    },
  } as unknown as Document;
  const calls: boolean[] = [];
  let done = false;
  assert.equal(
    startPhotoTransition(
      source,
      (shared) => {
        assert.equal(source.style.viewTransitionName, "old");
        calls.push(shared);
      },
      () => {
        done = true;
      },
      doc,
      false,
    ),
    fake,
  );
  assert.deepEqual(calls, []);
  callback();
  finish();
  await finished;
  await Promise.resolve();
  assert.deepEqual(calls, [true]);
  assert.equal(done, true);
  assert.equal(source.style.viewTransitionName, "old");
});

test("an unsupported/failed transition falls back without leaking the source name", async () => {
  const source = image();
  const calls: boolean[] = [];
  const throws = {
    startViewTransition() {
      throw new Error("not available");
    },
  } as unknown as Document;
  assert.equal(
    startPhotoTransition(
      source,
      (shared) => calls.push(shared),
      () => {},
      throws,
      false,
    ),
    undefined,
  );
  assert.equal(source.style.viewTransitionName, "old");
  const rejects = {
    startViewTransition() {
      return {
        ready: Promise.reject(new Error("skip")),
        finished: Promise.reject(new Error("skip")),
      };
    },
  } as unknown as Document;
  await new Promise<void>((resolve) => {
    startPhotoTransition(source, (shared) => calls.push(shared), resolve, rejects, false);
  });
  assert.equal(source.style.viewTransitionName, "old");
  assert.deepEqual(calls, [false, false]);
});
