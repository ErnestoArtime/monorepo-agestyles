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
export async function allowed() {
  return (await AsyncStorage.getItem(preferenceKey)) !== "off";
}
export async function savePreference(enabled: boolean) {
  await AsyncStorage.setItem(preferenceKey, enabled ? "on" : "off");
}

let pending: Promise<boolean> | undefined;
async function check() {
  if (!Updates.isEnabled || !["preview", "pilot"].includes(Updates.channel ?? "")) return false;
  if (!(await allowed())) return false;
  const network = await Network.getNetworkStateAsync();
  if (network.type !== Network.NetworkStateType.WIFI || !network.isConnected) return false;
  const result = await Updates.checkForUpdateAsync();
  if (!result.isAvailable || !(await allowed())) return false;
  if ((await Network.getNetworkStateAsync()).type !== Network.NetworkStateType.WIFI) return false;
  // Never reload a running checkout or editor.
  return (await Updates.fetchUpdateAsync()).isNew;
}

export function downloadOnWifi() {
  pending ??= check().finally(() => {
    pending = undefined;
  });
  return pending;
}
