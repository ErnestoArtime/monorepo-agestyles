import { useReducedMotion } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { WebSidebar } from "./web-sidebar";

type MobileMenuValue = { visible: boolean; open: () => void; close: () => void };
const MobileMenuContext = createContext<MobileMenuValue | null>(null);

/**
 * The side menu of a wide browser, as a slide-in panel on phones (and narrow browsers): every
 * section of Negocio one tap from any page, without going through «Más». The panel closes when
 * a destination is chosen.
 */
export function MobileMenuProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);
  const value = useMemo(() => ({ visible, open, close }), [visible, open, close]);
  return (
    <MobileMenuContext.Provider value={value}>
      {children}
      <MobileMenuPanel visible={visible} onClose={close} />
    </MobileMenuContext.Provider>
  );
}

function MobileMenuPanel({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useBusinessTheme();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(340, Math.round(width * 0.88));
  const reduced = useReducedMotion();
  const [slide] = useState(() => new Animated.Value(0));
  const [keepForExit, setKeepForExit] = useState(false);
  const mounted = visible || keepForExit;

  useEffect(() => {
    // Mount the panel immediately, retaining it only through the closing animation.
    if (visible) setKeepForExit(true);
    if (!mounted) return;
    if (reduced) {
      slide.setValue(visible ? 1 : 0);
      if (!visible) setKeepForExit(false);
      return;
    }
    const transition = Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? 200 : 160,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    transition.start(({ finished }) => {
      if (finished && !visible) setKeepForExit(false);
    });
    return () => transition.stop();
  }, [visible, mounted, reduced, slide]);

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable
          style={[styles.scrim, { backgroundColor: "rgba(0,0,0,0.5)" }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar menú"
        />
        <Animated.View
          style={[
            styles.panel,
            {
              width: panelWidth,
              backgroundColor: theme.surface,
              transform: [
                {
                  translateX: slide.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-panelWidth, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <WebSidebar variant="drawer" onNavigate={onClose} />
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Whether the menu is over the page, whose bar it covers. */
export const useMobileMenuOpen = () => useContext(MobileMenuContext)?.visible ?? false;

/** Hamburger for the header of any page: opens the menu. */
export function MenuButton({ color }: { color?: string }) {
  const theme = useBusinessTheme();
  const menu = useContext(MobileMenuContext);
  return (
    <Pressable
      onPress={() => menu?.open()}
      accessibilityRole="button"
      accessibilityLabel="Abrir menú de navegación"
      hitSlop={6}
      style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}
    >
      <Icon name="menu" size={24} color={color ?? theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row" },
  scrim: { ...StyleSheet.absoluteFillObject },
  panel: { height: "100%" },
  button: { height: 48, width: 48, alignItems: "center", justifyContent: "center", marginLeft: 4 },
});
