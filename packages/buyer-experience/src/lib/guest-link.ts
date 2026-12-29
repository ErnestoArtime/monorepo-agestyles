import { claimGuestOrders } from "@agestyles/api-client/buyer-order-actions";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { sdk } from "../config";
import { deviceOrders } from "./device-orders-store";

/**
 * The link of the email that proves who bought without an account (AG-255) opens
 * `/account/orders#vincular=…`. It is kept until there is a session and taken out of the address
 * first, so it is not left in the history nor in the analytics.
 */
const KEY = "agestyles:guest-link";

async function adopt() {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  const token = window.location.hash.match(/[#&]vincular=([\w.-]+)/)?.[1];
  if (!token) return;
  window.history.replaceState(
    window.history.state,
    "",
    window.location.pathname + window.location.search,
  );
  await AsyncStorage.setItem(KEY, token);
}
const adopted = adopt().catch(() => undefined);

export async function hasGuestLink() {
  await adopted;
  return Boolean(await AsyncStorage.getItem(KEY).catch(() => null));
}

/** With a session: what to tell the person, or null when there was no link or no connection. */
export async function redeemGuestLink(
  email: string,
): Promise<{ message: string; ok: boolean } | null> {
  await adopted;
  const token = await AsyncStorage.getItem(KEY).catch(() => null);
  if (!token) return null;
  try {
    const { linked } = await claimGuestOrders(sdk.client, token);
    await AsyncStorage.removeItem(KEY);
    const own = (await deviceOrders.list()).filter(
      (order) => order.email?.toLowerCase() === email.toLowerCase(),
    );
    await deviceOrders.remove(own.map(({ groupId }) => groupId));
    return {
      ok: true,
      message: linked
        ? linked === 1
          ? "La compra que hiciste sin cuenta ya está en Mis pedidos."
          : `Las ${linked} compras que hiciste sin cuenta ya están en Mis pedidos.`
        : "Tus compras ya estaban en tu cuenta.",
    };
  } catch (cause) {
    const { status, message } = cause as { status?: number; message?: string };
    // Without connection it is tried again the next time.
    if (status !== 400 && status !== 403) return null;
    await AsyncStorage.removeItem(KEY);
    return { ok: false, message: message || "El enlace no es válido o ha caducado." };
  }
}
