import { markNotificationsRead } from "@agestyles/api-client/notifications";
import {
  NotificationsProvider,
  PushRegistrar,
  useNotifications,
  useNotificationTapHandler,
} from "@agestyles/features-notifications";
import { useToast } from "@agestyles/ui-native";
import { useGlobalSearchParams, usePathname, useRouter, type Href } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isStoreBlocked, useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useLeavePage } from "../hooks/use-leave-guard";
import { routeForTarget, toFetcher } from "../lib/notifications";

type Destination = { sellerId: string; route: string; notificationId?: string };

function PushAndTaps() {
  const router = useRouter();
  const toast = useToast();
  const { seller, sellers, selectSeller, reloadSellers } = useBusiness();
  const { fetcher, refreshUnread } = useNotifications();
  const mayLeave = useLeavePage();
  const { confirmLeaving } = useSalesQueue();
  /** Where to go once its store is the one open. */
  const [next, setNext] = useState<Destination | null>(null);
  const switching = useRef(false);

  // The phone receives the notices of every store of the person: one of another store changes to
  // it first (AG-257), asking as «Cambiar de tienda» does if something would be lost.
  const openIn = useCallback(
    async (destination: Destination) => {
      if (switching.current) return;
      switching.current = true;
      try {
        const find = (list: typeof sellers) => list.find(({ id }) => id === destination.sellerId);
        const store = find(sellers) ?? find(await reloadSellers());
        if (!store || isStoreBlocked(store)) {
          toast.show("Ese aviso es de una tienda que ya no puedes abrir.", "error");
          return;
        }
        if (!(await mayLeave()) || !(await confirmLeaving("store"))) return;
        await selectSeller(store);
        toast.show(`Has cambiado a ${store.name}.`, "info");
        setNext(destination);
      } catch {
        toast.show("No se pudo abrir la tienda de ese aviso. Vuelve a intentarlo.", "error");
      } finally {
        switching.current = false;
      }
    },
    [confirmLeaving, mayLeave, reloadSellers, selectSeller, sellers, toast],
  );

  useEffect(() => {
    if (!next || next.sellerId !== seller?.id) return;
    setNext(null);
    if (next.notificationId)
      void markNotificationsRead(fetcher, "vendor", { ids: [next.notificationId] })
        .then(refreshUnread)
        .catch(() => undefined);
    router.push(next.route as Href);
  }, [fetcher, next, refreshUnread, router, seller?.id]);

  useNotificationTapHandler((target, { notification_id: notificationId, seller_id: sellerId }) => {
    const route = routeForTarget(target) ?? "/notifications";
    // Without its store (sent before AG-257, or of the administration) it opens as always.
    if (sellerId && sellerId !== seller?.id) {
      void openIn({ sellerId, route, notificationId });
      return false;
    }
    // Deferred so a tap that cold-starts the app lands after the navigator has mounted.
    setTimeout(() => router.push(route as Href), 0);
  });

  // In a browser the notice opens the inbox and says of which store.
  const inbox = usePathname() === "/notifications";
  const { tienda } = useGlobalSearchParams<{ tienda?: string }>();
  const asked = inbox && typeof tienda === "string" ? tienda : "";
  useEffect(() => {
    if (!asked) return;
    router.setParams({ tienda: undefined });
    if (asked !== seller?.id) void openIn({ sellerId: asked, route: "/notifications" });
    // Only when a notice asks for it, not each time the store changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  return <PushRegistrar app="business" />;
}

/**
 * Notifications of the selected store for every screen of the business session: the unread
 * count behind the bell, push registration and taps on a push. Nothing runs without a store
 * and a loaded member; changing store starts a fresh count.
 */
export function NotificationsShell({ children }: { children: ReactNode }) {
  const { request, seller, member } = useBusiness();
  const fetcher = useMemo(() => toFetcher(request), [request]);
  const enabled = Boolean(seller && member);
  return (
    <NotificationsProvider
      scope="vendor"
      fetcher={fetcher}
      enabled={enabled}
      identity={JSON.stringify([seller?.id, member?.id])}
    >
      {enabled ? <PushAndTaps /> : null}
      {children}
    </NotificationsProvider>
  );
}
