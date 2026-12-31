import { motion } from "@agestyles/design-tokens";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { Colors } from "../../constants/theme";
import React, { useCallback, useEffect, useRef } from "react";
import { useReducedMotion } from "@agestyles/ui-native";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

interface ToastProps {
  message: string;
  visible: boolean;
  onHide: () => void;
  duration?: number;
  type?: "success" | "error" | "info";
}

export function Toast({ message, visible, onHide, duration = 3000, type = "success" }: ToastProps) {
  const colorScheme = useColorScheme();
  const reduced = useReducedMotion();
  const colors = Colors[colorScheme ?? "light"];
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(50)).current;

  const hideToast = useCallback(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: reduced ? 0 : motion.shared,
        easing: Easing.bezier(...motion.easeIn),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: reduced ? 0 : 50,
        duration: reduced ? 0 : motion.shared,
        easing: Easing.bezier(...motion.easeIn),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) onHide();
    });
  }, [opacity, translateY, onHide, reduced]);

  useEffect(() => {
    if (visible) {
      // Fade in and slide up
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: reduced ? 0 : motion.shared,
          easing: Easing.bezier(...motion.easeOut),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: reduced ? 0 : motion.shared,
          easing: Easing.bezier(...motion.easeOut),
          useNativeDriver: true,
        }),
      ]).start();

      // Auto hide after duration
      const timer = setTimeout(() => {
        hideToast();
      }, duration);

      return () => {
        clearTimeout(timer);
        opacity.stopAnimation();
        translateY.stopAnimation();
      };
    }
  }, [visible, duration, opacity, translateY, hideToast, reduced]);

  if (!visible) {
    return null;
  }

  return (
    <Animated.View
      style={[
        styles.container,
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <View style={[styles.toast, { backgroundColor: colors.tint, borderColor: colors.border }]}>
        <Text style={[styles.message, { color: colors.onTint }]}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    bottom: 100,
    left: 20,
    right: 20,
    alignItems: "center",
    zIndex: 1000,
  },
  toast: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    minWidth: 200,
    borderWidth: StyleSheet.hairlineWidth,
  },
  message: {
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
});
