/**
 * The steps of a purchase in the history of the browser (AG-304), so its Back goes one step back
 * instead of out of the page. The steps are the same screen with the same address: each entry is a
 * copy of the page's own (the router keeps its `id` there) with the number of the step.
 */
type HistoryWindow = Pick<
  Window,
  "history" | "location" | "addEventListener" | "removeEventListener"
>;
const stepOf = (state: unknown) => {
  const step = (state as { step?: unknown } | null)?.step;
  return typeof step === "number" ? step : 0;
};
const idOf = (state: unknown) => (state as { id?: unknown } | null)?.id;

export function createStepHistory(win: HistoryWindow, onStep: (step: number) => void) {
  let current = 0;
  let id: unknown;
  let arrived: (() => void) | null = null;

  const onPop = (event: PopStateEvent) => {
    // Another page: the router takes care of it.
    if (idOf(event.state) === undefined || idOf(event.state) !== id) return;
    event.stopImmediatePropagation();
    const step = stepOf(event.state);
    if (arrived) {
      arrived();
      arrived = null;
    } else if (step < current) {
      current = step;
      onStep(step);
    } else if (step > current) {
      // Forward would skip what each step saves: back to where the purchase is.
      win.history.go(current - step);
    }
  };
  win.addEventListener("popstate", onPop, { capture: true });

  return {
    /** The purchase went on or back by itself: the history follows it. */
    goTo(step: number) {
      if (step > current) {
        id = idOf(win.history.state);
        for (let next = current + 1; next <= step; next += 1)
          win.history.pushState({ ...win.history.state, step: next }, "", win.location.href);
      } else if (step < current) win.history.go(step - current);
      current = step;
    },
    /** Takes the steps out before the purchase is replaced by another page. */
    async leave() {
      if (!current) return;
      await new Promise<void>((resolve) => {
        // A browser that does not answer must not keep the buyer from the confirmation.
        const timer = setTimeout(resolve, 300);
        arrived = () => {
          clearTimeout(timer);
          resolve();
        };
        win.history.go(-current);
        current = 0;
      });
      arrived = null;
    },
    stop() {
      win.removeEventListener("popstate", onPop, { capture: true });
    },
  };
}
