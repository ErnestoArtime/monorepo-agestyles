import React, { useEffect, useMemo, useRef } from "react";
import { View, useColorScheme } from "react-native";
import { mapHtml, parseMapMessage, type MapPoint } from "./map-html";

export type MapPickerProps = {
  /** Current point, if any; moving it from outside recentres the map. */
  value: MapPoint | null;
  onChange: (point: MapPoint) => void;
  /** Recenter without placing a pin when the seller only picked a neighborhood. */
  center?: MapPoint;
  radiusKm?: number;
  height?: number;
  showSearch?: boolean;
  scheme?: "light" | "dark";
};

/**
 * Interactive map of La Habana to choose a location (store position, delivery address). Reused by
 * Negocio (store information) and Tienda (delivery address). Web version: an iframe.
 */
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
  const frame = useRef<HTMLIFrameElement | null>(null);
  const html = useMemo(() => mapHtml(value, dark, showSearch), [showSearch]);
  const initial = useRef(value);
  initial.current = value;

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const point = parseMapMessage(event.data);
      if (point) onChange(point);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [onChange]);

  function syncPoint() {
    frame.current?.contentWindow?.postMessage(
      {
        type: "agestyles-map-set",
        centerLat: center?.lat,
        centerLng: center?.lng,
        radiusKm,
        dark,
        lat: value?.lat ?? null,
        lng: value?.lng ?? null,
      },
      "*",
    );
  }
  useEffect(syncPoint, [value?.lat, value?.lng, dark, center?.lat, center?.lng, radiusKm]);

  return (
    <View style={{ height, borderRadius: 12, overflow: "hidden" }}>
      {React.createElement("iframe", {
        ref: frame,
        srcDoc: html,
        onLoad: syncPoint,
        title: "Mapa para elegir la ubicación",
        style: { border: 0, width: "100%", height: "100%" },
        sandbox: "allow-scripts",
        referrerPolicy: "strict-origin-when-cross-origin",
      })}
    </View>
  );
}
