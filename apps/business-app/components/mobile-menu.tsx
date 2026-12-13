import { useReducedMotion } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

type MobileMenuValue = { open: () => void; close: () => void };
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
  const value = useMemo(() => ({ open, close }), [open, close]);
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
  const slide = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (visible && !mounted) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (reduced) {
      slide.setValue(visible ? 1 : 0);
      if (!visible) setMounted(false);
      return;
    }
    const transition = Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? 200 : 160,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    transition.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => transition.stop();
  }, [visible, mounted, reduced, slide]);

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[styles.scrim, { backgroundColor: "rgba(0,0,0,0.5)", opacity: slide }]}
        />
        <Pressable
          style={styles.scrim}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar menú"
        />
        <Animated.View
          renderToHardwareTextureAndroid={!reduced}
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

/** Hamburger for the header of any page: opens the menu. */
export function MenuButton() {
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
      <Icon name="menu" size={24} color={theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row" },
  scrim: { ...StyleSheet.absoluteFillObject },
  panel: { height: "100%" },
  button: { height: 48, width: 48, alignItems: "center", justifyContent: "center", marginLeft: 4 },
});
