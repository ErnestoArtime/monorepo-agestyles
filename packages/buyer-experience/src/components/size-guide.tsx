import { mediaVariant } from "@agestyles/api-client/media";
import type { SizeGuide } from "@agestyles/api-client/product-page";
import { Icon } from "@agestyles/icons";
import { BottomSheet, useUiTheme } from "@agestyles/ui-native";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { PhotoViewer } from "./photo-viewer";

/** «Guía de tallas» next to the sizes of a product (AG-256), as its store wrote it. */
export function SizeGuideLink({ guide }: { guide: SizeGuide }) {
  const { color } = useUiTheme();
  const [open, setOpen] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const { photo, text } = guide;
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.link}>
        <Icon name="ruler" size={16} color={color.action} />
        <Text style={[styles.linkText, { color: color.action }]}>Guía de tallas</Text>
      </Pressable>
      {open ? (
        <BottomSheet visible title="Guía de tallas" onClose={() => setOpen(false)}>
          {text ? (
            <Text selectable style={[styles.text, { color: color.text }]}>
              {text}
            </Text>
          ) : null}
          {photo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ampliar la guía de tallas"
              onPress={() => setEnlarged(true)}
            >
              <Image
                source={{ uri: mediaVariant(photo, 800) }}
                contentFit="contain"
                style={[styles.photo, { backgroundColor: color.placeholder }]}
              />
            </Pressable>
          ) : null}
          {enlarged && photo ? (
            <PhotoViewer
              images={[photo]}
              label="Guía de tallas"
              onClose={() => setEnlarged(false)}
            />
          ) : null}
        </BottomSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  linkText: { fontSize: 14, fontWeight: "600" },
  text: { fontSize: 15, lineHeight: 23 },
  photo: { width: "100%", height: 320, borderRadius: 12 },
});
