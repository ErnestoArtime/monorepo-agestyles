import * as Network from "expo-network";
import * as Updates from "expo-updates";

let pending: Promise<boolean> | undefined;
async function check() {
  if (!Updates.isEnabled || !["preview", "pilot"].includes(Updates.channel ?? "")) return false;
  const network = await Network.getNetworkStateAsync();
  if (network.type !== Network.NetworkStateType.WIFI || !network.isConnected) return false;
  const result = await Updates.checkForUpdateAsync();
  if (!result.isAvailable) return false;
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
