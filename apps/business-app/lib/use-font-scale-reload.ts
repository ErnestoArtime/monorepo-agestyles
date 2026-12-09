import { reloadAppAsync } from "expo";
import { useEffect, useRef } from "react";
import { Platform, useWindowDimensions } from "react-native";

/**
 * Android keeps the app alive when the system text size changes, and texts already measured stay
 * clipped (titles, filters, tabs). Closing and reopening fixes it, so the app reloads itself.
 * The session and the cart are stored on the device and survive the reload.
 */
export function useFontScaleReload() {
  const { fontScale } = useWindowDimensions();
  const initial = useRef(fontScale);
  useEffect(() => {
    if (Platform.OS !== "android" || Math.abs(fontScale - initial.current) < 0.01) return;
    initial.current = fontScale;
    void reloadAppAsync("El tamaño de letra cambió");
  }, [fontScale]);
}
