import { parseWebPushToken } from "@agestyles/notifications";
import webpush from "web-push";

/** Web push needs the server's VAPID key pair; without it browsers are simply not targeted. */
function vapid() {
  const publicKey = process.env.AGESTYLES_WEB_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.AGESTYLES_WEB_PUSH_PRIVATE_KEY?.trim();
  const subject = process.env.AGESTYLES_WEB_PUSH_SUBJECT?.trim();
  return publicKey && privateKey && subject ? { subject, publicKey, privateKey } : null;
}

export const webPushEnabled = () => vapid() !== null;

/** `gone`: the browser removed the subscription, so the device must be revoked. */
export async function sendWebPush(
  token: string,
  payload: { title: string; body: string; data: Record<string, unknown> },
): Promise<"sent" | "gone" | "failed"> {
  const keys = vapid();
  const subscription = parseWebPushToken(token);
  if (!subscription) return "gone";
  if (!keys) return "failed";
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: keys,
      TTL: 24 * 60 * 60,
      timeout: 10_000,
    });
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
}
