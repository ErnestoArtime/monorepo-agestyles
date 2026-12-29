import { useCallback, useEffect, useState } from "react";
import { useBusiness } from "../context/business-context";

/** One read per store while the app runs, shared by the screens that colour the stock. */
const cache = new Map<string, number>();

/** Units left at which the store wants to be warned; 0, the usual, is only when it runs out. */
export function useStockAlert() {
  const { seller, request } = useBusiness();
  const id = seller?.id;
  const [threshold, setThreshold] = useState(() => (id ? (cache.get(id) ?? 0) : 0));
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    if (!id) return;
    let current = true;
    setThreshold(cache.get(id) ?? 0);
    request<{ threshold: number; can_edit: boolean }>("/vendor/agestyles/stock-alert")
      .then((data) => {
        cache.set(id, data.threshold);
        if (!current) return;
        setThreshold(data.threshold);
        setCanEdit(data.can_edit);
      })
      // Without it only what is sold out stands out, as for a store that chose nothing.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [id, request]);

  const save = useCallback(
    async (next: number) => {
      if (!id) return;
      const data = await request<{ threshold: number }>("/vendor/agestyles/stock-alert", "POST", {
        threshold: next,
      });
      cache.set(id, data.threshold);
      setThreshold(data.threshold);
    },
    [id, request],
  );
  return { threshold, canEdit, save };
}
