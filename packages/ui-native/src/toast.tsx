import { motion } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  Platform,
  useWindowDimensions,
} from "react-native";
import { useReducedMotion } from "./motion";
import { TopLayer } from "./top-layer";
import { useUiTheme } from "./theme";

export type ToastTone = "success" | "error" | "info";
export type ToastAction = { label: string; onPress: () => void };
type ToastValue = { show: (message: string, tone?: ToastTone, action?: ToastAction) => void };

const noop: ToastValue = { show: () => undefined };
const ToastContext = createContext<ToastValue>(noop);

/** Feedback for any action: `const toast = useToast(); toast.show("Añadido a favoritos")`. */
export const useToast = () => useContext(ToastContext);

type Entry = { id: number; message: string; tone: ToastTone; action?: ToastAction };

/**
 * Short message at the bottom of the screen, above the tab bar, that disappears by itself. A new
 * message replaces the current one. Mount once near the root of each app.
 */
export function ToastProvider({
  children,
  bottomOffset = 84,
}: {
  children: React.ReactNode;
  /** Distance from the bottom edge; keeps the message clear of the tab bar. */
  bottomOffset?: number;
}) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const counter = useRef(0);
  const show = useCallback((message: string, tone: ToastTone = "success", action?: ToastAction) => {
    counter.current += 1;
    setEntry({ id: counter.current, message, tone, action });
  }, []);
  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastView entry={entry} bottomOffset={bottomOffset} onDone={() => setEntry(null)} />
    </ToastContext.Provider>
  );
}

function ToastView({
  entry,
  bottomOffset,
  onDone,
}: {
  entry: Entry | null;
  bottomOffset: number;
  onDone: () => void;
}) {
  const { color } = useUiTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    if (!entry) return;
    opacity.setValue(0);
    lift.setValue(reduced ? 0 : 12);
    const entrance = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: reduced ? 0 : motion.brief,
        easing: Easing.bezier(...motion.easeOut),
        useNativeDriver: true,
      }),
      Animated.timing(lift, {
        toValue: 0,
        duration: reduced ? 0 : motion.standard,
        easing: Easing.bezier(...motion.easeOut),
        useNativeDriver: true,
      }),
    ]);
    entrance.start();
    const timer = setTimeout(
      () => {
        Animated.timing(opacity, {
          toValue: 0,
          duration: reduced ? 0 : motion.brief,
          easing: Easing.bezier(...motion.easeIn),
          useNativeDriver: true,
        }).start(({ finished }) => finished && onDone());
      },
      entry.action ? 7000 : entry.tone === "error" ? 4200 : 2600,
    );
    return () => {
      clearTimeout(timer);
      entrance.stop();
      opacity.stopAnimation();
      lift.stopAnimation();
    };
    // The effect restarts for each new message only.
  }, [entry?.id, reduced]);

  if (!entry) return null;
  // In a wide browser the main buttons are at the bottom: the message goes at the top (AG-304).
  const place = Platform.OS === "web" && width >= 900 ? { top: 20 } : { bottom: bottomOffset };
  const accent =
    entry.tone === "error" ? color.error : entry.tone === "success" ? color.success : color.action;
  return (
    <TopLayer>
      <View pointerEvents="box-none" style={[styles.layer, place]}>
        <Animated.View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[
            styles.toast,
            {
              backgroundColor: color.surface,
              borderColor: color.border,
              opacity,
              transform: [{ translateY: lift }],
            },
          ]}
        >
          <Icon
            name={entry.tone === "error" ? "alert" : entry.tone === "success" ? "check" : "bell"}
            size={18}
            color={accent}
          />
          <Text style={[styles.text, { color: color.text }]}>{entry.message}</Text>
          {entry.action ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={entry.action.label}
              hitSlop={8}
              onPress={() => {
                entry.action?.onPress();
                onDone();
              }}
            >
              <Text style={[styles.action, { color: color.action }]}>{entry.action.label}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </View>
    </TopLayer>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", left: 16, right: 16, alignItems: "center", zIndex: 100 },
  toast: {
    maxWidth: 520,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  text: { flexShrink: 1, fontSize: 14, fontWeight: "600" },
  action: { fontSize: 14, fontWeight: "700", paddingLeft: 6 },
});
