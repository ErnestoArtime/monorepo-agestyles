import React, { useEffect, useMemo, useRef } from "react";
import { View, useColorScheme } from "react-native";
import { WebView } from "react-native-webview";
import { mapHtml, parseMapMessage } from "./map-html";
import type { MapPickerProps } from "./map-picker";

/** Phone version of `MapPicker`: the same Leaflet page inside a WebView. */
export function MapPicker({
  value,
  onChange,
  height = 320,
  center,
  radiusKm,
  showSearch = true,
  scheme,
}: MapPickerProps) {
  const system = useColorScheme();
  const dark = (scheme ?? system) === "dark";
  const webview = useRef<WebView | null>(null);
  const html = useMemo(() => mapHtml(value, dark, showSearch), [showSearch]);

  function syncPoint() {
    webview.current?.injectJavaScript(
      `window.postMessage(${JSON.stringify(
        JSON.stringify({
          type: "agestyles-map-set",
          centerLat: center?.lat,
          centerLng: center?.lng,
          radiusKm,
          dark,
          lat: value?.lat ?? null,
          lng: value?.lng ?? null,
        }),
      )},"*");true;`,
    );
  }
  useEffect(syncPoint, [value?.lat, value?.lng, dark, center?.lat, center?.lng, radiusKm]);

  return (
    <View style={{ height, borderRadius: 12, overflow: "hidden" }}>
      <WebView
        ref={webview}
        originWhitelist={["*"]}
        source={{ html }}
        onLoadEnd={syncPoint}
        javaScriptEnabled
        geolocationEnabled
        nestedScrollEnabled
        onMessage={(event) => {
          const point = parseMapMessage(event.nativeEvent.data);
          if (point) onChange(point);
        }}
        accessibilityLabel="Mapa para elegir la ubicación"
      />
    </View>
  );
}
