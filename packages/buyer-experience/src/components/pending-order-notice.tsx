import { useToast } from "@agestyles/ui-native";
import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { buyerHref, buyerPathname } from "../config";
import { useCart } from "../context/cart-context";
import { useCustomer } from "../context/customer-context";
import { keepDeviceOrder } from "../lib/device-orders-store";
import { forgetAgentCode } from "../lib/agent-code";
import { findPendingOrder } from "../lib/pending-order";
import { completedOrderGroup, isCartCompleted, pendingOrders } from "../lib/pending-order-store";
import { rememberPurchase } from "../lib/purchase-confirmation";

/**
 * Opens the confirmation of an order that was created although its answer never arrived. Checked
 * when the store opens and each time the app comes back to the foreground.
 */
export function PendingOrderNotice() {
  const router = useRouter();
  const toast = useToast();
  const pathname = usePathname();
  const { cart, clearCart } = useCart();
  const { customer, loading } = useCustomer();
  const customerId = customer?.id ?? null;
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (loading || checking.current) return;
    checking.current = true;
    try {
      const found = await findPendingOrder(pendingOrders, customerId, {
        isCompleted: isCartCompleted,
        complete: completedOrderGroup,
      });
      if (!found) return;
      rememberPurchase(found.group.id, found.group.orders.length, customerId, found.group.orders);
      if (!customerId) void keepDeviceOrder(found.group, null);
      const target = buyerHref({
        pathname: "/marketplace-confirmation",
        params: { groupId: found.group.id },
      });
      if (buyerPathname(pathname) === "/checkout") router.replace(target);
      else router.push(target);
      toast.show("Se cortó la conexión, pero tu pedido quedó registrado.", "success");
      await Promise.allSettled([
        cart?.id === found.cartId ? clearCart() : undefined,
        forgetAgentCode(),
      ]);
    } finally {
      checking.current = false;
    }
  }, [cart?.id, clearCart, customerId, loading, pathname, router, toast]);

  const latest = useRef(check);
  useEffect(() => {
    latest.current = check;
  }, [check]);

  useEffect(() => {
    if (loading) return;
    void latest.current();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void latest.current();
    });
    return () => subscription.remove();
  }, [customerId, loading]);

  return null;
}
