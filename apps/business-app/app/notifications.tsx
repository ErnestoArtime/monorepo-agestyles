import { NotificationInbox } from "@agestyles/features-notifications";
import { Redirect, useRouter, type Href } from "expo-router";
import { ScreenFrame } from "../components/screen-frame";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useResponsive } from "../hooks/use-responsive";
import { routeForTarget } from "../lib/notifications";

export default function NotificationsScreen() {
  const router = useRouter();
  const { isWideWeb } = useResponsive();
  const { seller, ready } = useBusiness();
  const { admin } = useAdmin();
  // Wait for the stored session to be read: a page reload must not bounce to the start screen.
  if (!ready) return null;
  // An administrator without a store has another inbox.
  if (!seller) return <Redirect href={(admin ? "/admin/avisos" : "/entrada") as Href} />;
  return (
    <ScreenFrame title="Avisos">
      <NotificationInbox
        wide={isWideWeb}
        onOpenTarget={(target) => {
          const route = routeForTarget(target);
          if (route) router.push(route as Href);
        }}
      />
    </ScreenFrame>
  );
}
