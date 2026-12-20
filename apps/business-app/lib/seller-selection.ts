// Serialize the server-side selection too. Ignoring stale UI responses alone would
// leave the server on the previous store when requests arrive out of order.
export function sellerSelectionQueue() {
  let revision = 0;
  let pending = Promise.resolve();
  return {
    cancel() {
      revision++;
      return pending;
    },
    run(select: (current: () => boolean) => Promise<void>) {
      const id = ++revision;
      const current = () => id === revision;
      const next = pending.then(async () => {
        if (current()) await select(current);
      });
      pending = next.catch(() => undefined);
      return next;
    },
  };
}
