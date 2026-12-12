export { UpdatePreferences } from "./preferences";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useToast, useUiTheme } from "@agestyles/ui-native";
import { nativeApplicationVersion } from "expo-application";
import { useEffect, useState } from "react";
import { AppState, Platform, Text } from "react-native";
import { downloadIfAllowed } from "./download";

type AppId = "buyer" | "business";
type Policy = {
  revision: number;
  ttlSeconds: number;
  notice: string | null;
  otaEnabled: boolean;
  appId: AppId;
  platform: string;
  schemaVersion: 1;
};
function valid(value: unknown, app: AppId): value is Policy {
  if (!value || typeof value !== "object") return false;
  const p = value as Policy;
  return (
    p.schemaVersion === 1 &&
    p.appId === app &&
    p.platform === Platform.OS &&
    Number.isSafeInteger(p.revision) &&
    p.revision > 0 &&
    Number.isInteger(p.ttlSeconds) &&
    p.ttlSeconds >= 30 &&
    p.ttlSeconds <= 86400 &&
    typeof p.otaEnabled === "boolean" &&
    (p.notice === null || (typeof p.notice === "string" && p.notice.length <= 200))
  );
}

export function UpdateNotice({ app }: { app: AppId }) {
  const toast = useToast();
  const [notice, setNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const base = process.env.EXPO_PUBLIC_MOBILE_CONFIG_URL;
    if (!base || !["android", "web"].includes(Platform.OS)) return;
    const url = base + "?appId=" + app + "&schemaVersion=1&platform=" + Platform.OS;
    const key = "ag95:" + url;
    let active = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout>;
    let current: Policy | undefined;
    let etag = "";
    let failures = 0;
    let nextCheck = 0;
    let nextDownload = 0;
    const controller = new AbortController();
    async function sync() {
      if (!active || busy || AppState.currentState === "background") return;
      clearTimeout(timer);
      if (Date.now() < nextCheck) {
        timer = setTimeout(sync, nextCheck - Date.now());
        return;
      }
      busy = true;
      const request = new AbortController();
      const cancel = () => request.abort();
      controller.signal.addEventListener("abort", cancel);
      const timeout = setTimeout(cancel, 6000);
      try {
        const headers: Record<string, string> = {
          "x-publishable-api-key": process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY ?? "",
        };
        if (etag) headers["If-None-Match"] = etag;
        const response = await fetch(url, { headers, signal: request.signal });
        if (response.status !== 304) {
          if (!response.ok) throw Error();
          const policy: unknown = await response.json();
          if (!active) return;
          if (!valid(policy, app) || policy.revision < (current?.revision ?? 0)) throw Error();
          current = policy;
          etag = response.headers.get("etag") ?? "";
          setNotice(policy.notice);
          await AsyncStorage.setItem(key, JSON.stringify({ policy, etag })).catch(() => {});
        }
        if (!current) throw Error();
        failures = 0;
        nextCheck = Date.now() + current.ttlSeconds * 1000;
        if (active && current.otaEnabled && Date.now() >= nextDownload) {
          nextDownload = Date.now() + 3600000;
          void downloadIfAllowed()
            .then((downloaded) => {
              if (active && downloaded) setReady(true);
            })
            .catch(() => {});
        }
      } catch {
        failures = Math.min(6, failures + 1);
        nextCheck = Date.now() + Math.round(5000 * 2 ** failures * (1 + Math.random()));
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        busy = false;
        if (active) timer = setTimeout(sync, Math.max(0, nextCheck - Date.now()));
      }
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync();
    });
    void AsyncStorage.getItem(key)
      .then((raw) => {
        if (!raw || !active || current) return;
        const cached = JSON.parse(raw);
        if (valid(cached?.policy, app)) {
          current = cached.policy;
          etag = typeof cached.etag === "string" ? cached.etag : "";
          setNotice(cached.policy.notice);
        }
      })
      .catch(() => {})
      .finally(sync);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      subscription.remove();
    };
  }, [app]);
  const message = ready ? "Actualización lista para el próximo inicio." : notice;
  useEffect(() => {
    if (message) toast.show(message, "info");
  }, [message, toast]);
  return null;
}

export function AppVersion() {
  const { color } = useUiTheme();
  if (Platform.OS === "web" || !nativeApplicationVersion) return null;
  return (
    <Text
      selectable
      style={{ color: color.muted, fontSize: 13, paddingHorizontal: 16, paddingVertical: 16 }}
    >
      Versión {nativeApplicationVersion}
    </Text>
  );
}
