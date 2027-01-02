type RegionPreference = { regionId: string | null; countryCode: string | null };
type RegionRead = { generation: number; selectionRevision: number };

/** Distinguish the last started read from a later explicit choice while storage/network awaits. */
export function createRegionReadOrder() {
  let generation = 0;
  let selectionRevision = 0;
  let explicit: RegionPreference | null = null;
  return {
    begin(): RegionRead {
      return { generation: ++generation, selectionRevision };
    },
    isCurrent(ticket: RegionRead): boolean {
      return ticket.generation === generation;
    },
    select(regionId: string, countryCode: string): number {
      explicit = { regionId, countryCode };
      return ++selectionRevision;
    },
    selectionCurrent(revision: number): boolean {
      return revision === selectionRevision;
    },
    selectionChanged(ticket: RegionRead): boolean {
      return ticket.selectionRevision !== selectionRevision;
    },
    preference(savedRegionId: string | null, savedCountryCode: string | null): RegionPreference {
      return explicit ?? { regionId: savedRegionId, countryCode: savedCountryCode };
    },
  };
}

/** Keep non-atomic key pairs and successive cache writes in order, even after a failed write. */
export function createLatestRegionWrites() {
  let pending: Promise<void> = Promise.resolve();
  return (isCurrent: () => boolean, write: () => Promise<void>): Promise<void> => {
    const next = pending.then(async () => {
      if (isCurrent()) await write();
    });
    pending = next.catch(() => undefined);
    return next;
  };
}
