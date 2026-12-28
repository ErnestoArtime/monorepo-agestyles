import { Icon } from "@agestyles/icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useUiTheme } from "./theme";

const STARS = [1, 2, 3, 4, 5];
const WORDS = ["", "Muy mal", "Mal", "Normal", "Bien", "Muy bien"];

/** An average or a rating as stars. The text is what counts: the drawing is hidden to readers. */
export function RatingStars({
  value,
  label,
  size = 16,
}: {
  value: number;
  /** «4,5 de 5, 12 opiniones». */
  label: string;
  size?: number;
}) {
  const { color } = useUiTheme();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.stars}>
      {STARS.map((star) => (
        <View key={star} style={{ width: size, height: size }}>
          <Icon name="star" size={size} color={color.muted} strokeWidth={1.4} />
          <View style={[styles.fill, { width: Math.max(0, Math.min(1, value - star + 1)) * size }]}>
            <Icon name="star" size={size} color={color.warning} fill={color.warning} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Choosing from 1 to 5, as a group of options so the keyboard and screen readers know it. */
export function RatingInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const { color } = useUiTheme();
  return (
    <View style={styles.input}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Nota" style={styles.stars}>
        {STARS.map((star) => (
          <Pressable
            key={star}
            onPress={() => onChange(star)}
            accessibilityRole="radio"
            accessibilityLabel={`${star} de 5, ${WORDS[star]}`}
            accessibilityState={{ checked: value === star }}
            aria-checked={value === star}
            style={styles.option}
          >
            <Icon
              name="star"
              size={32}
              color={star <= value ? color.warning : color.muted}
              fill={star <= value ? color.warning : "none"}
              strokeWidth={1.4}
            />
          </Pressable>
        ))}
      </View>
      <Text style={[styles.word, { color: color.text }]}>{WORDS[value] || "Elige una nota"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: "row", alignItems: "center" },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  input: { alignItems: "center", gap: 4 },
  option: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  word: { fontSize: 15, fontWeight: "600" },
});
