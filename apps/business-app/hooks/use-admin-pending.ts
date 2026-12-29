import { useEffect, useRef, useState } from "react";
import { useAdmin } from "../context/admin-context";
import type { Pending } from "../lib/admin-pending";

/** Counted again on changing page, as deciding is what changes it, but not more than this often. */
const EVERY = 15_000;

export function useAdminPending(enabled: boolean, place: string): Pending | null {
  const { admin, adminRequest } = useAdmin();
  const [pending, setPending] = useState<Pending | null>(null);
  const last = useRef(0);
  const active = enabled && Boolean(admin);
  useEffect(() => {
    if (!active || Date.now() - last.current < EVERY) return;
    last.current = Date.now();
    adminRequest<{ pending: Pending }>("/admin/agestyles/pending")
      .then((data) => setPending(data.pending))
      // The menu works the same without its numbers.
      .catch(() => undefined);
  }, [active, adminRequest, place]);
  return active ? pending : null;
}
