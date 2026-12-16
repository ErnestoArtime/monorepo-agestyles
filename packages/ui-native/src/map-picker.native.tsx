import React, { useEffect, useMemo, useRef } from "react";
import { View, useColorScheme } from "react-native";
import { WebView } from "react-native-webview";
import { mapHtml, parseMapMessage } from "./map-html";
import type { MapPickerProps } from "./map-picker";

/** Phone version of `MapPicker`: the same Leaflet page inside a WebView. */
export function MapPicker({ value, onChange, height = 320, showSearch = true }: MapPickerProps) {
  const dark = useColorScheme() === "dark";
  const webview = useRef<WebView | null>(null);
  const html = useMemo(() => mapHtml(value, dark, showSearch), [dark, showSearch]);

  function syncPoint() {
    webview.current?.injectJavaScript(
      `window.postMessage(${JSON.stringify(
        JSON.stringify({
          type: "agestyles-map-set",
          lat: value?.lat ?? null,
          lng: value?.lng ?? null,
        }),
      )},"*");true;`,
    );
  }
  useEffect(syncPoint, [value?.lat, value?.lng]);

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
