import {
  listNotifications,
  type Fetcher,
  type NotificationScope,
} from "@agestyles/api-client/notifications";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";

type NotificationsValue = {
  sessionKey: string;
  scope: NotificationScope;
  fetcher: Fetcher;
  unreadCount: number;
  /** Re-reads the unread count (cheap: one entry). */
  refreshUnread: () => Promise<void>;
  /** Lets the inbox keep the bell in step with what it just read or loaded. */
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
};

const NotificationsContext = createContext<NotificationsValue | null>(null);

/**
 * Keeps the unread count for the bell. It polls once a minute and whenever the app
 * comes back to the foreground; `identity` (for example the selected store) resets it.
 */
export function NotificationsProvider({
  scope,
  fetcher,
  enabled,
  identity = "",
  pollMs = 60_000,
  children,
}: {
  scope: NotificationScope;
  fetcher: Fetcher;
  enabled: boolean;
  identity?: string;
  pollMs?: number;
  children: React.ReactNode;
}) {
  const sessionKey = JSON.stringify([scope, identity, enabled]);
  const session = useMemo(() => ({ key: sessionKey, revision: 0 }), [sessionKey]);
  const active = useRef(session);
  active.current = session;
  const [snapshot, setSnapshot] = useState({ session, count: 0 });
  const unreadCount = snapshot.session === session ? snapshot.count : 0;
  const setUnreadCount = useCallback(
    (next: React.SetStateAction<number>) => {
      if (active.current !== session || !enabled) return;
      session.revision++;
      setSnapshot((previous) => ({
        session,
        count:
          typeof next === "function"
            ? next(previous.session === session ? previous.count : 0)
            : next,
      }));
    },
    [session, enabled],
  );
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;

  const refreshUnread = useCallback(async () => {
    if (!enabled || active.current !== session) return;
    const revision = ++session.revision;
    try {
      const page = await listNotifications(latestFetcher.current, scope, { limit: 1 });
      if (revision === session.revision) setUnreadCount(page.unread_count);
    } catch {
      // The bell keeps its last known count; the inbox itself reports errors.
    }
  }, [enabled, scope, session, setUnreadCount]);

  useEffect(() => {
    if (!enabled) return;
    void refreshUnread();
    const timer = setInterval(() => void refreshUnread(), pollMs);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshUnread();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [enabled, identity, pollMs, refreshUnread]);

  const value = useMemo<NotificationsValue>(
    () => ({ sessionKey, scope, fetcher, unreadCount, refreshUnread, setUnreadCount }),
    [sessionKey, scope, fetcher, unreadCount, refreshUnread, setUnreadCount],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications needs a NotificationsProvider.");
  return value;
}

/** For headers rendered where a provider may be absent (signed-out screens). */
export function useOptionalNotifications(): NotificationsValue | null {
  return useContext(NotificationsContext);
}
