import * as Location from "expo-location";

export type GeoResult =
  | { ok: true; lat: number; lng: number }
  | { ok: false; reason: "denied" | "blocked" | "unavailable" };

/**
 * Asks for the location permission at the moment it is needed (the browser or the phone shows
 * its own prompt) and returns the current position. `blocked` means the permission was refused
 * for good, so the person has to allow it from the browser or phone settings.
 */
export async function currentPosition(): Promise<GeoResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") {
      return { ok: false, reason: permission.canAskAgain === false ? "blocked" : "denied" };
    }
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return { ok: true, lat: position.coords.latitude, lng: position.coords.longitude };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
