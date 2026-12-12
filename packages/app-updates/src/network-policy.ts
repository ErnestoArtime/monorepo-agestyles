export type DownloadMode = "auto" | "wifi" | "off";

export function downloadMode(saved: string | null): DownloadMode {
  if (saved === null || saved === "auto") return "auto";
  // A prior explicit "on" authorized Wi-Fi only.
  return saved === "on" || saved === "wifi" ? "wifi" : "off";
}

export function acceptsNetwork(
  mode: DownloadMode,
  network: { type?: string; isConnected?: boolean; isInternetReachable?: boolean },
) {
  if (mode === "off" || !network.isConnected || network.isInternetReachable === false) return false;
  return network.type === "WIFI" || (mode === "auto" && network.type === "CELLULAR");
}
