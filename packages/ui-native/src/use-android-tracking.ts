import { Platform, useWindowDimensions } from "react-native";

// Fabric 0.81.5 caches text by layout attributes (TextMeasureCache.h), not by
// the Android scale when enableFontScaleChangesUpdatingLayout is off. Slightly
// open tracking as text grows so each scale gets its own measurement. Leave
// font size, nonlinear SP conversion, wrapping and input state to the platform.
export function useAndroidTracking() {
  const { fontScale } = useWindowDimensions();
  return Platform.OS === "android" && Number.isFinite(fontScale) ? (fontScale - 1) * 0.1 : 0;
}
