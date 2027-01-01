import {
  RESTOCK_COPY,
  cancelRestockAlert,
  listRestockRequests,
  offersRestockAlert,
  requestRestockAlert,
} from "@agestyles/api-client/restock-alerts";
import { useToast } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { buyerHref } from "../config";
import { useCustomer } from "../context/customer-context";
import { notificationsFetcher } from "../lib/notifications-fetcher";

/** What was asked for before signing in, to finish it once back on the product (AG-304). */
let askedBeforeSigningIn: string | null = null;

/**
 * «Avísame cuando vuelva» for the chosen option of a product (AG-164). Nothing is asked to the
 * server while it can be bought; `offered` is only true when a store selling this option allows it.
 */
export function useRestockAlert(
  productId: string | null,
  variantId: string | undefined,
  soldOut: boolean,
) {
  const { customer } = useCustomer();
  const toast = useToast();
  const router = useRouter();
  const customerId = customer?.id ?? null;
  const [offeredFor, setOfferedFor] = useState<string | null>(null);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const wanted = soldOut && productId && variantId ? variantId : null;
  const offered = Boolean(wanted && offeredFor === wanted);
  const canRequest = useRef(false);
  const generation = useRef<symbol | null>(null);
  useEffect(() => {
    const current = Symbol();
    generation.current = current;
    setOfferedFor(null);
    setWaiting([]);
    setBusy(false);
    if (wanted && productId) {
      const read = async () => {
        const enabled = await offersRestockAlert(notificationsFetcher, productId, wanted);
        if (generation.current !== current) return;
        let list = customerId ? await listRestockRequests(notificationsFetcher) : [];
        if (generation.current !== current) return;
        canRequest.current = enabled;
        const known = list.some((item) => item.variant_id === wanted);
        const pending = askedBeforeSigningIn === wanted;
        // Seen again without signing in, it was given up.
        if (pending) askedBeforeSigningIn = null;
        if (pending && customerId && enabled && !known) {
          list = await requestRestockAlert(notificationsFetcher, {
            product_id: productId,
            variant_id: wanted,
          });
          if (generation.current !== current) return;
          toast.show(RESTOCK_COPY.asked);
        }
        setWaiting(list.map((item) => item.variant_id));
        // A shop switching off new alerts keeps existing requests. The buyer can still cancel.
        if (enabled || list.some((item) => item.variant_id === wanted)) setOfferedFor(wanted);
        setCheckedFor(wanted);
      };
      void read().catch(() => {
        if (generation.current === current)
          toast.show("No se pudieron consultar los avisos de reposición.", "error");
      });
    }
    return () => {
      generation.current = null;
    };
  }, [wanted, productId, customerId, toast]);
  const isWaiting = Boolean(variantId && waiting.includes(variantId));

  /** `beforeLeaving` closes the quick view before the sign-in page opens. */
  async function toggle(beforeLeaving?: () => void) {
    if (!offered || !productId || !variantId || busy) return;
    if (!customerId) {
      toast.show(RESTOCK_COPY.signedOut, "info");
      beforeLeaving?.();
      askedBeforeSigningIn = variantId;
      router.push(
        buyerHref({
          pathname: "/(drawer)/(tabs)/account/login",
          params: {
            producto: productId,
            variante: variantId,
            // In a browser the page of the product is the previous step. The quick view is gone.
            ...(Platform.OS === "web" && !beforeLeaving ? { volver: "1" } : {}),
          },
        }),
      );
      return;
    }
    const current = generation.current;
    setBusy(true);
    try {
      const list = isWaiting
        ? await cancelRestockAlert(notificationsFetcher, variantId)
        : await requestRestockAlert(notificationsFetcher, {
            product_id: productId,
            variant_id: variantId,
          });
      if (generation.current !== current) return;
      setWaiting(list.map((item) => item.variant_id));
      if (isWaiting && !canRequest.current) setOfferedFor(null);
      toast.show(isWaiting ? RESTOCK_COPY.canceled : RESTOCK_COPY.asked);
    } catch (error) {
      if (generation.current !== current) return;
      const signedOut = (error as { status?: number } | null)?.status === 401;
      toast.show(signedOut ? RESTOCK_COPY.signedOut : RESTOCK_COPY.failed, "error");
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  /** It is sold out and nobody will say when it is back: there is something else to offer. */
  const refused = Boolean(wanted && checkedFor === wanted && !offered);
  return { offered, refused, isWaiting, busy, toggle };
}
