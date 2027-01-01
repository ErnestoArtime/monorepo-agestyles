/**
 * Changes to the cart, one after another (AG-304). The server locks a cart while it changes it, so
 * two at once ended in a 409; and several clicks on «+» are one change to the last number.
 */
export function createCartQueue(
  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
) {
  let tail: Promise<unknown> = Promise.resolve();
  const latest = new Map<string, symbol>();

  function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  }

  return {
    run,
    /** Sends only the last change of a line, once `quiet` ms have gone by without another. */
    change(line: string, send: () => Promise<void>, quiet = 0): Promise<void> {
      const ticket = Symbol();
      latest.set(line, ticket);
      const overtaken = () => latest.get(line) !== ticket;
      return run(async () => {
        if (overtaken()) return;
        if (quiet) await wait(quiet);
        if (overtaken()) return;
        await send();
      });
    },
    /** Takes the line out: what was still to be sent about its quantity no longer matters. */
    remove(line: string, send: () => Promise<void>): Promise<void> {
      latest.set(line, Symbol());
      return run(send);
    },
  };
}

/** The server answers with the changed line at the end: the ones already on screen stay put. */
export function keepLineOrder<T extends { id: string }>(
  lines: readonly T[],
  before: readonly string[],
): T[] {
  const place = new Map(before.map((id, index) => [id, index]));
  return [...lines].sort(
    (a, b) => (place.get(a.id) ?? before.length) - (place.get(b.id) ?? before.length),
  );
}
