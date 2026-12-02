import React, { useMemo } from "react";
import { View } from "react-native";

export type QrCodeProps = {
  /** The module matrix, `true` where a module is dark (see `qrMatrix` in the API client). */
  matrix: boolean[][];
  /** Side of the whole code in pixels, quiet zone included. */
  size?: number;
  /** A QR is always dark on light, even in the dark theme, so scanners can read it. */
  dark?: string;
  light?: string;
  accessibilityLabel?: string;
};

const QUIET_ZONE = 4;

/**
 * A QR code drawn with plain views (one per run of dark modules in a row), so it needs no SVG
 * or image library and renders the same on web and on the phone.
 */
export function QrCode({
  matrix,
  size = 200,
  dark = "#000000",
  light = "#ffffff",
  accessibilityLabel = "Código QR",
}: QrCodeProps) {
  const modules = matrix.length;
  const unit = size / (modules + QUIET_ZONE * 2);
  const rows = useMemo(
    () =>
      matrix.map((row) => {
        const runs: { start: number; length: number }[] = [];
        row.forEach((cell, column) => {
          const last = runs[runs.length - 1];
          if (!cell) return;
          if (last && last.start + last.length === column) last.length += 1;
          else runs.push({ start: column, length: 1 });
        });
        return runs;
      }),
    [matrix],
  );
  if (!modules) return null;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ width: size, height: size, backgroundColor: light }}
    >
      {rows.map((runs, y) =>
        runs.map((run) => (
          <View
            key={`${y}-${run.start}`}
            style={{
              position: "absolute",
              left: (run.start + QUIET_ZONE) * unit,
              top: (y + QUIET_ZONE) * unit,
              width: run.length * unit,
              height: unit,
              backgroundColor: dark,
            }}
          />
        )),
      )}
    </View>
  );
}
