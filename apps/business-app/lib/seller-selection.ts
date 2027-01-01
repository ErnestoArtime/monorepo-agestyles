// Serialize the server-side selection too. Ignoring stale UI responses alone would
// leave the server on the previous store when requests arrive out of order.
export function sellerSelectionQueue() {
  let revision = 0;
  let pending: Promise<unknown> = Promise.resolve();
  return {
    cancel() {
      revision++;
      return pending;
    },
    /** What `select` gives, or nothing when a later choice took its place. */
    run<T>(select: (current: () => boolean) => Promise<T>): Promise<T | undefined> {
      const id = ++revision;
      const current = () => id === revision;
      const next = pending.then(() => (current() ? select(current) : undefined));
      pending = next.catch(() => undefined);
      return next;
    },
  };
}

// A failed membership read must not release the queue while the server is
// still applying the selection. Wait for both requests even on failure.
export async function selectedMembership<T>(
  selection: Promise<unknown>,
  membership: Promise<T>,
): Promise<T> {
  const [selected, member] = await Promise.allSettled([selection, membership]);
  if (selected.status === "rejected") throw selected.reason;
  if (member.status === "rejected") throw member.reason;
  return member.value;
}
