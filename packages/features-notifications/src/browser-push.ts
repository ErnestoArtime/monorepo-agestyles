import { Platform } from "react-native";

/**
 * Push for the web version (installed as an app or open in the browser): the service worker
 * `/sw.js` shows the notices, and the browser's subscription is registered as this device's
 * token (`webpush:` + JSON). Needs the server's public VAPID key at build time.
 */

const vapidKey = () => (process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();

export function browserPushSupported(): boolean {
  return (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export const browserPushConfigured = () => vapidKey().length > 0;

export const browserPermission = (): NotificationPermission => window.Notification.permission;

export const askBrowserPermission = () => window.Notification.requestPermission();

function applicationServerKey(key: string) {
  const padded = `${key}${"=".repeat((4 - (key.length % 4)) % 4)}`;
  const raw = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** This browser's device token, subscribing it first if needed. */
export async function browserPushToken(): Promise<string> {
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(vapidKey()),
    }));
  return `webpush:${JSON.stringify(subscription.toJSON())}`;
}

export async function browserUnsubscribe(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}
