import { completeCart, retrieveCart } from "@agestyles/api-client/store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { sdk } from "../config";
import { createPendingOrders } from "./pending-order";

export const pendingOrders = createPendingOrders(AsyncStorage);

export async function isCartCompleted(cartId: string) {
  const { cart } = await retrieveCart(sdk.client, cartId);
  return Boolean((cart as { completed_at?: string | Date | null }).completed_at);
}

export async function completedOrderGroup(cartId: string) {
  const result = await completeCart(sdk.client, cartId);
  return result.type === "order_group" ? result.order_group : null;
}
