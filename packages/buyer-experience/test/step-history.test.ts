import assert from "node:assert/strict";
import { test } from "node:test";
import { createStepHistory } from "../src/lib/step-history.ts";

/** A browser history: `go` moves and tells it later, as the real one. */
function browser() {
  const entries: unknown[] = [{ id: "cart" }, { id: "checkout" }];
  let at = 1;
  let router = 0;
  let listener: ((event: PopStateEvent) => void) | null = null;
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
  const win = {
    location: { href: "/checkout" },
    history: {
      get state() {
        return entries[at];
      },
      pushState(state: unknown) {
        entries.splice(at + 1, entries.length, state);
        at += 1;
      },
      go(delta: number) {
        setTimeout(() => {
          at = Math.max(0, Math.min(entries.length - 1, at + delta));
          let taken = false;
          listener?.({
            state: entries[at],
            stopImmediatePropagation: () => (taken = true),
          } as unknown as PopStateEvent);
          if (!taken) router += 1;
        }, 0);
      },
    },
    addEventListener: (_: string, next: typeof listener) => (listener = next),
    removeEventListener: () => (listener = null),
  };
  return {
    win: win as unknown as Window,
    at: () => at,
    router: () => router,
    press: async (delta: number) => {
      win.history.go(delta);
      await settled();
    },
    settled,
  };
}

test("Back goes one step back and only then out of the purchase", async () => {
  const page = browser();
  const seen: number[] = [];
  const steps = createStepHistory(page.win, (step) => seen.push(step));
  steps.goTo(1);
  steps.goTo(2);
  assert.equal(page.at(), 3);
  await page.press(-1);
  await page.press(-1);
  assert.deepEqual(seen, [1, 0]);
  assert.equal(page.router(), 0);
  await page.press(-1);
  assert.equal(page.router(), 1, "the router takes the buyer to the cart");
});

test("Forward never skips a step", async () => {
  const page = browser();
  const seen: number[] = [];
  const steps = createStepHistory(page.win, (step) => seen.push(step));
  steps.goTo(1);
  await page.press(-1);
  await page.press(1);
  await page.settled();
  assert.deepEqual(seen, [0]);
  assert.equal(page.at(), 1);
});

test("the page's own «Atrás» and the confirmation leave no steps behind", async () => {
  const page = browser();
  const seen: number[] = [];
  const steps = createStepHistory(page.win, (step) => seen.push(step));
  steps.goTo(1);
  steps.goTo(2);
  steps.goTo(1);
  await page.settled();
  assert.equal(page.at(), 2);
  await steps.leave();
  assert.equal(page.at(), 1);
  await steps.leave();
  assert.deepEqual(seen, []);
  steps.stop();
});
