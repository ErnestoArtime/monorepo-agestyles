import { motion } from "@agestyles/design-tokens";
import { useEffect, useRef, useState } from "react";
import { Easing, Platform, StyleSheet, Text, type StyleProp, type TextStyle } from "react-native";
import { useReducedMotion } from "./motion";
import { animateNumber } from "./number-animation";

/** Presentation only: callers own the currency, rounding and authoritative value. */
export function AnimatedNumber({
  value,
  format,
  enabled = true,
  style,
}: {
  value: number;
  format: (value: number) => string;
  enabled?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const reduced = useReducedMotion();
  const animate = enabled && !reduced && Number.isFinite(value);
  const [displayed, setDisplayed] = useState(value);
  const latest = useRef(value);
  const previous = useRef({ value, animate });

  useEffect(() => {
    const before = previous.current;
    previous.current = { value, animate };
    if (!animate || !before.animate || !Number.isFinite(latest.current)) {
      latest.current = value;
      setDisplayed(value);
      return;
    }
    const from = latest.current;
    if (Object.is(from, value)) return;

    // Interpolate only the visual text; no pricing, totals or transaction data are changed.
    // An interrupted transition starts from the last displayed value rather than jumping back.
    return animateNumber(
      from,
      value,
      motion.standard,
      Easing.bezier(...motion.easeOut),
      (next) => {
        latest.current = next;
        setDisplayed(next);
      },
      {
        request: (tick) => requestAnimationFrame(tick),
        cancel: (frame) => cancelAnimationFrame(frame),
      },
    );
  }, [value, animate]);

  // Snap immediately on disabled/reduced-motion or first valid data after an invalid value.
  // The reader always sees the authoritative formatted value, never the transient digits.
  const visible =
    animate && previous.current.animate && Number.isFinite(displayed) ? displayed : value;
  const finalText = format(value);
  const visibleText = format(visible);
  if (Platform.OS === "web") {
    return (
      <Text style={[style, styles.digits]}>
        <Text aria-hidden>{visibleText}</Text>
        <Text style={styles.readerOnly}>{finalText}</Text>
      </Text>
    );
  }
  return (
    <Text accessible accessibilityLabel={finalText} style={[style, styles.digits]}>
      {visibleText}
    </Text>
  );
}

const styles = StyleSheet.create({
  digits: { fontVariant: ["tabular-nums"] },
  readerOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    opacity: 0,
  },
});
