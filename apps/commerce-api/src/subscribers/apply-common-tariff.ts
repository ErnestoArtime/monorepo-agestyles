import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { applyCommonTariff } from "../lib/delivery";
import { withNotificationRetries } from "../lib/notifications";

/** Approving a store puts its home delivery on the marketplace's tariff (AG-254). Safe to repeat. */
export default withNotificationRetries(
  "apply-common-tariff",
  async ({ event, container }: SubscriberArgs<{ id: string }>) => {
    if (event.data?.id) await applyCommonTariff(container, event.data.id);
  },
);

export const config: SubscriberConfig = {
  event: "seller.approved",
  context: { subscriberId: "agestyles-apply-common-tariff" },
};
