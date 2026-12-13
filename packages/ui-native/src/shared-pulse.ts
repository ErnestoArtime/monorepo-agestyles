/** One loop for all active blocks, stopped when the last one leaves or reduces motion. */
export function createSharedPulse(start: () => () => void) {
  let users = 0;
  let stop: (() => void) | undefined;
  return () => {
    if (users === 0) stop = start();
    users++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      users--;
      if (users === 0) {
        stop?.();
        stop = undefined;
      }
    };
  };
}
