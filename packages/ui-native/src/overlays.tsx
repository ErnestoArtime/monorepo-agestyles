import { motion } from "@agestyles/design-tokens";
import { Icon, type IconName } from "@agestyles/icons";
import React from "react";
import {
  Animated,
  Easing,
  useWindowDimensions,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardCover } from "./keyboard";
import { useReducedMotion } from "./motion";
import { Button } from "./components";
import { useUiTheme } from "./theme";

/** Room the system buttons take at the bottom of the open sheet. */
const SheetInset = React.createContext(0);

/** The scrolling content of a sheet and its fixed actions; `BottomSheet` puts one by itself. */
export function SheetBody({
  children,
  editor = false,
  footer,
}: {
  children: React.ReactNode;
  editor?: boolean;
  /** Sticky actions under the scrollable content (e.g. «Agregar al carrito»). */
  footer?: React.ReactNode;
}) {
  const { color } = useUiTheme();
  const bottom = React.useContext(SheetInset);
  const wide = Platform.OS === "web" && useWindowDimensions().width >= 900;
  return (
    <>
      <ScrollView
        key={editor ? "editor" : "detail"}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.sheetContent, !footer && { paddingBottom: 16 + bottom }]}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={[
            styles.sheetFooter,
            { borderTopColor: color.border, paddingBottom: Math.max(24, 12 + bottom) },
            wide && { justifyContent: "flex-end", paddingBottom: 16 },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </>
  );
}

/**
 * Bottom sheet (product detail, order detail, date filter). Closes with the
 * backdrop, the close button or the system back gesture. In a wide browser it is a
 * centred window instead, like in any other website (AG-304).
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  children,
  editor = false,
  fill = false,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  editor?: boolean;
  /** As tall as it can be, with children that scroll on their own (one `SheetBody` each). */
  fill?: boolean;
  footer?: React.ReactNode;
}) {
  const { color } = useUiTheme();
  const { height, width } = useWindowDimensions();
  const wide = Platform.OS === "web" && width >= 900;
  const compact = editor && width < 900;
  const reduced = useReducedMotion();
  // Android draws its three buttons over the sheet (AG-161); in a browser they are outside the page.
  const insets = useSafeAreaInsets();
  const { cover, onLayout } = useKeyboardCover();
  const bottom = Platform.OS === "web" || cover ? 0 : insets.bottom;
  const progress = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    if (!visible) {
      progress.setValue(0);
      return;
    }
    const show = Animated.timing(progress, {
      toValue: 1,
      duration: reduced ? 0 : motion.shared,
      easing: Easing.bezier(...motion.easeOut),
      useNativeDriver: true,
    });
    show.start();
    return () => show.stop();
  }, [visible, progress, reduced]);
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={onClose}
    >
      <View
        onLayout={onLayout}
        style={[
          styles.backdropHost,
          (editor || wide) && { justifyContent: "center" },
          { paddingBottom: cover },
        ]}
      >
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar"
        />
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            fill && { height: "92%" },
            editor && { maxWidth: 920, borderRadius: 16, overflow: "hidden" },
            wide && !fill && styles.window,
            wide && fill && { borderRadius: 16, overflow: "hidden" },
            compact && {
              maxHeight: "100%",
              height: "100%",
              borderRadius: 0,
              borderTopLeftRadius: 0,
              borderTopRightRadius: 0,
              paddingTop: insets.top + 8,
            },
            {
              backgroundColor: color.surface,
              ...(wide ? { opacity: progress } : {}),
              transform: [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [wide ? 16 : height, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {!editor && !wide && <View style={[styles.handle, { backgroundColor: color.border }]} />}
          <View style={styles.sheetHeader} pointerEvents="box-none">
            {editor && !wide && (
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Volver"
                style={styles.close}
              >
                <Icon name="arrowLeft" size={22} color={color.text} />
              </Pressable>
            )}
            {title ? (
              <Text accessibilityRole="header" style={[styles.sheetTitle, { color: color.text }]}>
                {title}
              </Text>
            ) : (
              <View />
            )}
            {(!editor || wide) && (
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
                hitSlop={10}
                style={styles.close}
              >
                <Icon name="close" size={22} color={color.text} />
              </Pressable>
            )}
          </View>
          <SheetInset.Provider value={bottom}>
            {fill ? (
              <View style={styles.sheetFill}>{children}</View>
            ) : (
              <SheetBody editor={editor} footer={footer}>
                {children}
              </SheetBody>
            )}
          </SheetInset.Provider>
        </Animated.View>
      </View>
    </Modal>
  );
}

export type DialogTone = "info" | "success" | "warning" | "error" | "danger";

const DIALOG_ICON: Record<DialogTone, IconName> = {
  info: "info",
  success: "check",
  warning: "alert",
  error: "alert",
  danger: "trash",
};

/**
 * Centred message or question with up to two actions. The tone gives it its icon and color, and
 * `danger` (something is deleted or taken away) also makes the main button red.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  tone = "success",
  icon,
  primary,
  secondary,
  onClose,
}: {
  visible: boolean;
  title: string;
  message?: string;
  tone?: DialogTone;
  /** Instead of the tone's own icon. */
  icon?: IconName;
  primary: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
  onClose: () => void;
}) {
  const { color } = useUiTheme();
  const reduced = useReducedMotion();
  const palette = {
    info: { fg: color.action, bg: color.quietSurface },
    success: { fg: color.success, bg: color.successSoft },
    warning: { fg: color.warning, bg: color.warningSoft },
    error: { fg: color.error, bg: color.errorSoft },
    danger: { fg: color.error, bg: color.errorSoft },
  }[tone];
  // The second press of a double click lands on the backdrop and closed what the first one opened.
  const openedAt = React.useRef(0);
  React.useEffect(() => {
    if (visible) openedAt.current = Date.now();
  }, [visible]);
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reduced ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <View style={styles.center}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={() => Date.now() - openedAt.current > 500 && onClose()}
          accessibilityRole="button"
          accessibilityLabel="Cerrar el mensaje"
        />
        <View
          accessibilityViewIsModal
          role="alertdialog"
          aria-label={title}
          style={[styles.dialog, { backgroundColor: color.surface, borderColor: color.border }]}
        >
          <ScrollView
            style={styles.dialogScroll}
            contentContainerStyle={styles.dialogBody}
            alwaysBounceVertical={false}
          >
            <View style={[styles.dialogIcon, { backgroundColor: palette.bg }]}>
              <Icon name={icon ?? DIALOG_ICON[tone]} size={26} color={palette.fg} />
            </View>
            <Text accessibilityRole="header" style={[styles.dialogTitle, { color: color.text }]}>
              {title}
            </Text>
            {message ? (
              <Text style={[styles.dialogText, { color: color.muted }]}>{message}</Text>
            ) : null}
          </ScrollView>
          <View style={styles.dialogActions}>
            <Button
              title={primary.label}
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={primary.onPress}
            />
            {secondary ? (
              <Button title={secondary.label} variant="secondary" onPress={secondary.onPress} />
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdropHost: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    maxHeight: "92%",
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
  },
  window: {
    maxWidth: 560,
    maxHeight: "88%",
    borderRadius: 16,
    overflow: "hidden",
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 4 },
  sheetHeader: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: { fontSize: 22, fontWeight: "700", flex: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sheetFill: { flex: 1, minHeight: 0 },
  sheetContent: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  sheetFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dialog: {
    width: "100%",
    maxWidth: 400,
    maxHeight: "90%",
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 20,
  },
  dialogScroll: { flexGrow: 0 },
  dialogBody: { alignItems: "center", gap: 8 },
  dialogIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  dialogTitle: { fontSize: 20, lineHeight: 26, fontWeight: "700", textAlign: "center" },
  dialogText: { fontSize: 15, lineHeight: 22, textAlign: "center" },
  dialogActions: { gap: 10 },
});
