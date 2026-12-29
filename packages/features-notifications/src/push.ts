import {
  registerPushDevice,
  removePushDevice,
  type Fetcher,
  type NotificationScope,
  type NotificationTarget,
  markNotificationsRead,
} from "@agestyles/api-client/notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  askBrowserPermission,
  browserPermission,
  browserPushConfigured,
  browserPushSupported,
  browserPushToken,
  browserUnsubscribe,
} from "./browser-push";
import { resolveExpoToken } from "./push-cache";
import { useNotifications } from "./provider";

export type AppName = "buyer" | "business";

/**
 * - unsupported: a browser without push, or Android inside Expo Go (needs a development build)
 * - unconfigured: the build has no EAS project id (apps) or no VAPID public key (web)
 * - denied / undetermined: the person has not allowed notifications (yet)
 * - granted: allowed, but this device is not registered with the server yet
 * - registered: this device receives push for the signed-in account
 */
export type PushStatus =
  | "checking"
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "undetermined"
  | "granted"
  | "registered"
  | "failed"
  | "unconfirmed";

const deviceKey = (scope: NotificationScope) => `agestyles.push.device.${scope}`;

type NotificationsModule = typeof import("expo-notifications");

function pushSupported(): boolean {
  if (Platform.OS === "web") return false;
  return !(
    Platform.OS === "android" && Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  );
}

function easProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

let handlersReady = false;
/** The last response survives until the app restarts, so each tap is opened only once. */
const handledResponses = new Set<string>();

/** Loaded on demand so web builds and Expo Go never touch the native module needlessly. */
async function notificationsModule(): Promise<NotificationsModule> {
  const Notifications = await import("expo-notifications");
  if (!handlersReady) {
    handlersReady = true;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  }
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "AgeStyles",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  return Notifications;
}

async function withTimeout<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function registerToken(
  fetcher: Fetcher,
  scope: NotificationScope,
  app: AppName,
  Notifications: NotificationsModule,
  stage: (reason: string) => void,
): Promise<boolean> {
  const projectId = easProjectId();
  if (!projectId) return false;
  stage(
    Platform.OS === "android"
      ? "No se pudo obtener el registro de Firebase."
      : "No se pudo obtener el registro de Apple.",
  );
  const devicePushToken = await withTimeout(Notifications.getDevicePushTokenAsync());
  stage("No se pudo completar el registro con Expo.");
  const request = async () =>
    (await withTimeout(Notifications.getExpoPushTokenAsync({ projectId, devicePushToken }))).data;
  const token =
    Platform.OS === "android" && typeof devicePushToken.data === "string"
      ? await resolveExpoToken(projectId, devicePushToken.data, request)
      : await request();
  stage("AgeStyles no pudo confirmar el registro. Comprueba tu conexión y tu sesión.");
  const { device } = await registerPushDevice(fetcher, scope, {
    token,
    app,
    platform: Platform.OS === "ios" ? "ios" : "android",
    appVersion: Constants.expoConfig?.version,
  });
  stage("No se pudo guardar la confirmación en este dispositivo.");
  await AsyncStorage.setItem(deviceKey(scope), device.id);
  return true;
}

/** The registration of this device, when it receives notices. */
export const thisDeviceId = (scope: NotificationScope) => AsyncStorage.getItem(deviceKey(scope));

/** Call before the session is dropped (sign out): the server stops pushing to this device. */
export async function unregisterThisDevice(
  fetcher: Fetcher,
  scope: NotificationScope,
): Promise<void> {
  const id = await AsyncStorage.getItem(deviceKey(scope));
  if (!id) return;
  try {
    await removePushDevice(fetcher, scope, id);
  } catch {
    // An already removed or unreachable device is harmless: the server revokes dead tokens.
  }
  await AsyncStorage.removeItem(deviceKey(scope));
  if (browserPushSupported()) await browserUnsubscribe().catch(() => undefined);
}

/**
 * Permission and registration state for this device. With the permission already granted it
 * registers silently; otherwise `enable()` asks, ideally from a screen that explains why.
 */
export function usePushRegistration(app: AppName) {
  const { fetcher, scope } = useNotifications();
  const [status, setStatus] = useState<PushStatus>("checking");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;

  const syncBrowser = useCallback(
    async (request: boolean) => {
      if (!browserPushConfigured()) return setStatus("unconfigured");
      try {
        let permission = browserPermission();
        if (permission === "default" && request) permission = await askBrowserPermission();
        if (permission !== "granted") {
          return setStatus(permission === "denied" ? "denied" : "undetermined");
        }
        // Without the explicit request, only a device that was already activated re-registers.
        if (!request && !(await AsyncStorage.getItem(deviceKey(scope)))) {
          return setStatus("granted");
        }
        const { device } = await registerPushDevice(latestFetcher.current, scope, {
          token: await browserPushToken(),
          app,
          platform: "web",
          appVersion: Constants.expoConfig?.version,
        });
        await AsyncStorage.setItem(deviceKey(scope), device.id);
        setStatus("registered");
      } catch {
        setStatus("granted");
      }
    },
    [app, scope],
  );

  const sync = useCallback(
    async (request: boolean) => {
      if (browserPushSupported()) return syncBrowser(request);
      if (!pushSupported()) return setStatus("unsupported");
      if (!easProjectId()) return setStatus("unconfigured");
      let failure = "No se pudieron consultar los permisos del teléfono.";
      setReason("");
      try {
        const Notifications = await notificationsModule();
        let permission = await Notifications.getPermissionsAsync();
        if (!permission.granted && request && permission.canAskAgain) {
          permission = await Notifications.requestPermissionsAsync();
        }
        if (!permission.granted) {
          return setStatus(permission.canAskAgain ? "undetermined" : "denied");
        }
        const registered = await registerToken(
          latestFetcher.current,
          scope,
          app,
          Notifications,
          (message) => {
            failure = message;
          },
        );
        setStatus(registered ? "registered" : "unconfigured");
      } catch {
        const prior = await AsyncStorage.getItem(deviceKey(scope)).catch(() => null);
        setReason(failure);
        setStatus(prior ? "unconfirmed" : "failed");
      }
    },
    [app, scope, syncBrowser],
  );

  useEffect(() => {
    void sync(false);
  }, [sync]);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      await sync(true);
    } finally {
      setBusy(false);
    }
  }, [sync]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      await unregisterThisDevice(latestFetcher.current, scope);
      setStatus("granted");
    } finally {
      setBusy(false);
    }
  }, [scope]);

  return { status, reason, busy, enable, disable };
}

/** Render once inside the provider: registers this device when the permission is already granted. */
export function PushRegistrar({ app }: { app: AppName }) {
  usePushRegistration(app);
  return null;
}

/**
 * Tapping a push opens the matching screen, also when the app was closed. The entry is
 * marked as read on a best-effort basis, unless the app answers `false` because it is not of the
 * store on screen (AG-257).
 */
export type TappedNotification = { notification_id?: string; seller_id?: string };
export function useNotificationTapHandler(
  onOpenTarget: (target: NotificationTarget, tapped: TappedNotification) => void | false,
) {
  const { fetcher, scope } = useNotifications();
  const open = useRef(onOpenTarget);
  open.current = onOpenTarget;
  const latestFetcher = useRef(fetcher);
  latestFetcher.current = fetcher;

  useEffect(() => {
    if (!pushSupported()) return;
    let active = true;
    let subscription: { remove(): void } | undefined;

    const handle = (response: import("expo-notifications").NotificationResponse | null) => {
      if (!response || !active) return;
      const responseId = response.notification.request.identifier;
      if (handledResponses.has(responseId)) return;
      handledResponses.add(responseId);
      const data = response.notification.request.content.data as
        (TappedNotification & { target?: NotificationTarget }) | undefined;
      const here = open.current(data?.target ?? null, data ?? {});
      if (here !== false && data?.notification_id) {
        markNotificationsRead(latestFetcher.current, scope, { ids: [data.notification_id] }).catch(
          () => undefined,
        );
      }
    };

    notificationsModule()
      .then(async (Notifications) => {
        if (!active) return;
        subscription = Notifications.addNotificationResponseReceivedListener(handle);
        handle(await Notifications.getLastNotificationResponseAsync());
      })
      .catch(() => undefined);

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [scope]);
}
