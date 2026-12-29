import { useOptionalNotifications } from "@agestyles/features-notifications";
import { useEffect, useState } from "react";
import { useBusiness } from "../context/business-context";

/** Unread notices of each store of the person, for the store switcher (AG-257). */
export function useStoreUnread() {
  const { request, seller, sellers } = useBusiness();
  const here = useOptionalNotifications()?.unreadCount ?? 0;
  const [unread, setUnread] = useState<Record<string, number>>({});
  const several = Boolean(seller) && sellers.length > 1;
  useEffect(() => {
    if (!several) return;
    let live = true;
    request<{ unread: Record<string, number> }>("/vendor/agestyles/notifications/unread")
      .then((result) => live && setUnread(result.unread ?? {}))
      // Only a hint: without it the switcher works the same.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [several, request, here]);
  const others = sellers
    .filter(({ id }) => id !== seller?.id)
    .reduce((sum, { id }) => sum + (unread[id] ?? 0), 0);
  return { unread, others };
}
