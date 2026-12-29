import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { emailGuestPurchase } from "../lib/guest-orders";
import { withNotificationRetries } from "../lib/notifications";

/** Who buys without an account has no «Mis pedidos»: the email is what they keep (AG-255). */
export default withNotificationRetries(
  "email-guest-purchase",
  ({ event, container }: SubscriberArgs<{ id: string }>) =>
    emailGuestPurchase(container, event.data.id),
);

export const config: SubscriberConfig = {
  event: "order_group.created",
  context: { subscriberId: "agestyles-email-guest-purchase" },
};
