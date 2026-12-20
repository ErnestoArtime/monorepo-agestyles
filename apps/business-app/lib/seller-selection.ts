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
