import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

/** Pixels from the bottom of the window drawn under the Android keyboard; 0 while it is closed. */
const CoverContext = createContext<number | null>(null);

/**
 * How much of a full-height view the keyboard covers, and the handler that view needs. When the
 * system already made the window smaller there is nothing left to cover.
 */
export function useKeyboardCover() {
  const cover = useContext(CoverContext) ?? 0;
  const full = useRef(0);
  const [height, setHeight] = useState(0);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    if (!cover || next > full.current) full.current = next;
    setHeight(next);
  };
  return { cover: Math.max(0, cover - Math.max(0, full.current - height)), onLayout };
}

function Fitted({ children }: { children: React.ReactNode }) {
  const { cover, onLayout } = useKeyboardCover();
  const insets = useSafeAreaInsets();
  // The keyboard is above the system buttons: nothing inside has to leave room for them.
  const inner = useMemo(() => (cover ? { ...insets, bottom: 0 } : insets), [cover, insets]);
  return (
    <View style={{ flex: 1, paddingBottom: cover }} onLayout={onLayout}>
      <SafeAreaInsetsContext.Provider value={inner}>{children}</SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * Ends the app where the Android keyboard starts, so what is being written stays in view (AG-197).
 * Drawing up to the edges of the screen, Android no longer shrinks the window by itself. Goes once
 * around the whole app; inside another one (the Tienda within Negocio) it does nothing.
 */
export function KeyboardArea({ children }: { children: React.ReactNode }) {
  const nested = useContext(CoverContext) !== null;
  const { bottom } = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(0);
  const active = Platform.OS === "android" && !nested;
  useEffect(() => {
    if (!active) return;
    const shown = Keyboard.addListener("keyboardDidShow", (event) =>
      setKeyboard(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener("keyboardDidHide", () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [active]);
  if (!active) return <>{children}</>;
  return (
    // The height reported leaves out the system buttons under the keyboard.
    <CoverContext.Provider value={keyboard ? keyboard + bottom : 0}>
      <Fitted>{children}</Fitted>
    </CoverContext.Provider>
  );
}
