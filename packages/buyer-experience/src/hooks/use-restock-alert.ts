import {
  RESTOCK_COPY,
  cancelRestockAlert,
  listRestockRequests,
  offersRestockAlert,
  requestRestockAlert,
} from "@agestyles/api-client/restock-alerts";
import { useToast } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { buyerHref } from "../config";
import { useCustomer } from "../context/customer-context";
import { notificationsFetcher } from "../lib/notifications-fetcher";

/**
 * «Avísame cuando vuelva» for the chosen option of a product (AG-164). Nothing is asked to the
 * server while it can be bought; `offered` is only true when the administration allows it.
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
  const [waiting, setWaiting] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const wanted = soldOut ? productId : null;
  const offered = Boolean(wanted && offeredFor === wanted);

  useEffect(() => {
    if (!wanted) return;
    let active = true;
    offersRestockAlert(notificationsFetcher, wanted)
      .then((enabled) => active && setOfferedFor(enabled ? wanted : null))
      .catch(() => active && setOfferedFor(null));
    return () => {
      active = false;
    };
  }, [wanted]);

  useEffect(() => {
    setWaiting([]);
    if (!offered || !customerId) return;
    let active = true;
    listRestockRequests(notificationsFetcher)
      .then((list) => active && setWaiting(list.map((item) => item.variant_id)))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [offered, customerId]);

  const isWaiting = Boolean(variantId && waiting.includes(variantId));

  /** `beforeLeaving` closes the quick view before the sign-in page opens. */
  async function toggle(beforeLeaving?: () => void) {
    if (!productId || !variantId || busy) return;
    if (!customerId) {
      toast.show(RESTOCK_COPY.signedOut, "info");
      beforeLeaving?.();
      router.push(buyerHref("/(drawer)/(tabs)/account/login"));
      return;
    }
    setBusy(true);
    try {
      const list = isWaiting
        ? await cancelRestockAlert(notificationsFetcher, variantId)
        : await requestRestockAlert(notificationsFetcher, {
            product_id: productId,
            variant_id: variantId,
          });
      setWaiting(list.map((item) => item.variant_id));
      toast.show(isWaiting ? RESTOCK_COPY.canceled : RESTOCK_COPY.asked);
    } catch (error) {
      const signedOut = (error as { status?: number } | null)?.status === 401;
      toast.show(signedOut ? RESTOCK_COPY.signedOut : RESTOCK_COPY.failed, "error");
    } finally {
      setBusy(false);
    }
  }

  return { offered, isWaiting, busy, toggle };
}
