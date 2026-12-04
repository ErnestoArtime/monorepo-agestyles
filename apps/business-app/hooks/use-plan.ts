import type { ModuleKey, StoreAccess } from "@agestyles/api-client/plans";
import { useCallback, useEffect, useState } from "react";
import { useBusiness } from "../context/business-context";

/** One read per store while the app runs; «Mi plan» refreshes it. */
const cache = new Map<string, StoreAccess>();

/**
 * What the selected store's plan includes (AG-82). Until it is known every module counts as
 * included, so nothing flickers as locked; the server enforces the plan either way.
 */
export function usePlan() {
  const { seller, request } = useBusiness();
  const sellerId = seller?.id ?? null;
  const [access, setAccess] = useState<StoreAccess | null>(
    sellerId ? (cache.get(sellerId) ?? null) : null,
  );
  const [error, setError] = useState(false);

  const load = useCallback(
    async (force = false) => {
      if (!sellerId) return;
      if (!force && cache.has(sellerId)) {
        setAccess(cache.get(sellerId)!);
        return;
      }
      try {
        const { access: next } = await request<{ access: StoreAccess }>("/vendor/agestyles/plan");
        cache.set(sellerId, next);
        setAccess(next);
        setError(false);
      } catch {
        setError(true);
      }
    },
    [request, sellerId],
  );

  useEffect(() => {
    setAccess(sellerId ? (cache.get(sellerId) ?? null) : null);
    void load();
  }, [load, sellerId]);

  const has = useCallback(
    (module: ModuleKey) => !access || access.modules.includes(module),
    [access],
  );
  const reload = useCallback(() => load(true), [load]);
  return { access, has, error, reload };
}
