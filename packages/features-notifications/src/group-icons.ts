import type { NotificationGroup } from "@agestyles/api-client/notifications";
import type { IconName } from "@agestyles/icons";
export const GROUP_ICONS: Record<NotificationGroup, IconName> = {
  orders: "package",
  payments: "creditCard",
  inventory: "warehouse",
  commissions: "tag",
  catalog: "boxes",
  account: "shieldCheck",
  following: "store",
};
