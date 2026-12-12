import { acceptsNetwork, downloadMode, type DownloadMode } from "./network-policy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Network from "expo-network";
import * as Updates from "expo-updates";

export const info = Updates.isEnabled
  ? {
      runtime: Updates.runtimeVersion,
      channel: Updates.channel,
      id: Updates.updateId,
      date: Updates.createdAt,
      embedded: Updates.isEmbeddedLaunch,
    }
  : null;
const preferenceKey = "ag95:wifi-downloads";
export async function readPreference() {
  return downloadMode(await AsyncStorage.getItem(preferenceKey));
}
export function savePreference(mode: DownloadMode) {
  return AsyncStorage.setItem(preferenceKey, mode);
}

async function canDownload() {
  const mode = await readPreference();
  return mode !== "off" && acceptsNetwork(mode, await Network.getNetworkStateAsync());
}

let pending: Promise<boolean> | undefined;
async function check() {
  if (!Updates.isEnabled || !["preview", "pilot"].includes(Updates.channel ?? "")) return false;
  if (!(await canDownload())) return false;
  const result = await Updates.checkForUpdateAsync();
  if (!result.isAvailable || !(await canDownload())) return false;
  // Never reload a running checkout or editor.
  return (await Updates.fetchUpdateAsync()).isNew;
}

export function downloadIfAllowed() {
  pending ??= check().finally(() => {
    pending = undefined;
  });
  return pending;
}

// An explicit tap authorizes this one download, even with automatic downloads off.
export async function installRequired(createdAt: string) {
  await pending?.catch(() => false);
  if (!Updates.isEnabled || !["preview", "pilot"].includes(Updates.channel ?? "")) throw Error();
  const result = await Updates.fetchUpdateAsync();
  if (
    !result.isNew ||
    !("createdAt" in result.manifest) ||
    !(Date.parse(result.manifest.createdAt) >= Date.parse(createdAt))
  )
    throw Error();
  await Updates.reloadAsync();
}
