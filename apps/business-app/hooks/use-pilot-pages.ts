import { useEffect, useState } from "react";
import { useBusiness } from "../context/business-context";

/**
 * «Punto de venta» and «Compras y proveedores»: open only for some stores, and the server says for
 * which. `enabled` avoids asking where they are not listed.
 */
export function usePilotPages(enabled = true) {
  const { seller, member, request } = useBusiness();
  const sellerId = enabled ? seller?.id : undefined;
  const owner = Boolean(member?.is_owner);
  const right = member?.permissions?.orders;
  const maySell = owner || right === "edit" || right === "manage";
  const [pos, setPos] = useState<string | null>(null);
  const [purchases, setPurchases] = useState<string | null>(null);
  useEffect(() => {
    setPurchases(null);
    if (!sellerId || !owner || process.env.EXPO_PUBLIC_PURCHASES !== "1") return;
    let live = true;
    void request<{ enabled: boolean }>("/vendor/agestyles/procurement?access=1")
      .then((result) => live && result.enabled && setPurchases(sellerId))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [owner, request, sellerId]);
  useEffect(() => {
    setPos(null);
    if (!sellerId || !maySell) return;
    let live = true;
    void request("/vendor/agestyles/pos")
      .then(() => live && setPos(sellerId))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [maySell, request, sellerId]);
  return {
    pos: Boolean(sellerId) && pos === sellerId,
    purchases: Boolean(sellerId) && purchases === sellerId,
  };
}
