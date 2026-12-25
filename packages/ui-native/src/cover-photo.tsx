import React from "react";
import { Image, Platform, StyleSheet } from "react-native";

/**
 * Decorative photo that fills its frame. On the web it is a plain `<img>`, which the browser
 * loads only when it comes near the screen; React Native Web downloads every one at once (AG-159).
 */
export function CoverPhoto({ uri }: { uri: string }) {
  if (Platform.OS === "web") {
    return React.createElement("img", {
      src: uri,
      alt: "",
      loading: "lazy",
      decoding: "async",
      draggable: false,
      style: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" },
    });
  }
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
}
