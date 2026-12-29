import type { StoreClosure } from "@agestyles/api-client/store-closure";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useBusiness } from "../context/business-context";

export type ClosureResponse = { closure: StoreClosure | null; can_edit: boolean };
export const CLOSURE_PATH = "/vendor/agestyles/store-closure";

/** Whether the selected store is closed for now (AG-257), read again each time it is shown. */
export function useStoreClosure() {
  const { request, seller } = useBusiness();
  const [data, setData] = useState<(ClosureResponse & { sellerId: string }) | null>(null);
  const sellerId = seller?.id;
  const load = useCallback(async () => {
    if (!sellerId) return;
    setData({ ...(await request<ClosureResponse>(CLOSURE_PATH)), sellerId });
  }, [request, sellerId]);
  useFocusEffect(
    useCallback(() => {
      void load().catch(() => undefined);
    }, [load]),
  );
  const reopen = useCallback(async () => {
    if (!sellerId) return;
    const result = await request<ClosureResponse>(CLOSURE_PATH, "POST", { closed: false });
    setData({ ...result, sellerId });
  }, [request, sellerId]);
  // What was read of another store says nothing about this one.
  const own = data?.sellerId === sellerId ? data : null;
  return { closure: own?.closure ?? null, canEdit: own?.can_edit ?? false, reopen };
}
