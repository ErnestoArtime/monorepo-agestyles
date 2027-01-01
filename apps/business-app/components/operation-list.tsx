import { Children, ReactNode, useEffect, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Icon, type IconName } from "@agestyles/icons";
import {
  Button,
  SkeletonCards,
  SkeletonRows,
  SkeletonStats,
  useDialog,
  useToast,
} from "@agestyles/ui-native";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { CONTENT_MAX, useResponsive } from "../hooks/use-responsive";
import { useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLeaveGuard } from "../hooks/use-leave-guard";
export { hasPermission } from "../lib/permissions";

export type SaveAction = {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  /** «Guardar» unless the button does something else. */
  title?: string;
  /** Why it cannot be saved yet; shown instead of the state. */
  problem?: string;
};

export function OperationList<T extends { id: string }>({
  title,
  subtitle,
  scope,
  loading,
  error,
  empty,
  isEmpty,
  onRefresh: refresh,
  dirty: written = false,
  save,
  full = false,
  skeleton = "rows",
  rows,
  footer,
  children,
}: {
  /** Shape of the placeholder shown while the first data is loading (AG-48). */
  skeleton?: "rows" | "cards" | "stats";
  /**
   * Kept for the callers that still pass it: phones now have the app header with the menu, so
   * the «← back» link above the title is gone.
   */
  backLabel?: string;
  title: string;
  subtitle: string;
  scope?: string;
  loading: boolean;
  error: string;
  empty?: string;
  /** Whether the screen has no records; defaults to "no rendered children". */
  isEmpty?: boolean;
  onRefresh?: () => void;
  /** There is something written and not saved: reloading asks first (AG-197). */
  dirty?: boolean;
  /**
   * The page is a form: its button stays at the bottom of the screen, in the same place and with
   * the same words everywhere, and leaving with changes asks first (AG-210).
   */
  save?: SaveAction;
  /** A form with something beside it: the whole page instead of the width of a form (AG-304). */
  full?: boolean;
  /** Main action kept at the bottom of the screen, above the tab bar, on phones. */
  rows?: { data: T[]; render: (item: T, index: number) => React.ReactElement; tail?: ReactNode };
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  // Inside the tabs their bar already keeps clear of Android's own buttons.
  const inTabs = (useSegments() as string[])[0] === "(tabs)";
  const insets = useSafeAreaInsets();
  const bottom = inTabs ? 0 : insets.bottom;
  const dirty = save ? save.dirty : written;
  useLeaveGuard(dirty);
  // The first load shows the placeholder instead of the content, so a section that is
  // already on screen does not announce «no hay…» before the data arrives (AG-48).
  const [loaded, setLoaded] = useState(!loading);
  // Only what could not be read is asked again: after a mistake in a field it was no help (AG-304).
  const [unread, setUnread] = useState(false);
  const wasLoading = useRef(loading);
  useEffect(() => {
    if (!loading) setLoaded(true);
    if (loading || wasLoading.current) setUnread(!loading && !!error);
    wasLoading.current = loading;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the error the reading ended with
  }, [loading]);
  const firstLoad = loading && !loaded;
  const dialog = useDialog();
  const toast = useToast();
  // A failed save is written at the top; from further down it would not be seen.
  const offset = useRef(0);
  useEffect(() => {
    if (error && offset.current > 80) toast.show(error, "error");
  }, [error, toast]);
  const onRefresh =
    refresh &&
    (() => {
      if (!dirty) return refresh();
      void dialog
        .confirm({
          tone: "warning",
          title: "¿Recargar y perder los cambios?",
          message: "Lo que has escrito en esta pantalla todavía no está guardado.",
          confirmLabel: "Recargar",
          cancelLabel: "Seguir editando",
        })
        .then((accepted) => accepted && refresh());
    });
  // Children are often a list of conditionals (`cond ? <X/> : null`), which is truthy even
  // when every branch rendered nothing, so count what actually renders.
  const nothingRendered = Children.toArray(children).length === 0;
  const showEmpty = isEmpty ?? nothingRendered;

  const header = (
    <>
      {/* Phones and narrow browsers already show the page name in the app header (and the menu
          reaches every section), so the big title and its description only appear with the
          website layout. */}
      {isWideWeb ? <Text style={styles.title}>{title}</Text> : null}
      {isWideWeb && subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {scope ? <Text style={styles.scope}>{scope}</Text> : null}
      {firstLoad || (loading && nothingRendered) ? (
        <View style={styles.placeholder} accessibilityLabel="Cargando">
          {skeleton === "cards" ? (
            <SkeletonCards />
          ) : skeleton === "stats" ? (
            <SkeletonStats />
          ) : (
            <SkeletonRows />
          )}
        </View>
      ) : null}
      {error ? (
        <View style={styles.message}>
          <View accessibilityRole="alert" style={styles.messageRow}>
            <Icon name="alert" color={theme.error} />
            <Text style={styles.error}>{error}</Text>
          </View>
          {onRefresh && unread && !loading && !dirty ? (
            <Button title="Recargar datos" variant="secondary" onPress={onRefresh} />
          ) : null}
        </View>
      ) : null}
      {firstLoad ? null : save && !full && isWideWeb ? (
        <View style={styles.form}>{children}</View>
      ) : (
        children
      )}
      {/* After the filters, not above them: they are what may be hiding the rest. */}
      {!loading && !error && !firstLoad && showEmpty && empty ? (
        <View style={styles.message}>
          <View style={styles.emptyState}>
            <View style={styles.symbol}>
              <Icon name="list" color={theme.action} size={20} />
            </View>
            <Text style={styles.empty}>{empty}</Text>
          </View>
        </View>
      ) : null}
    </>
  );
  const scrollProps = {
    keyboardShouldPersistTaps: "handled" as const,
    keyboardDismissMode: "on-drag" as const,
    style: styles.page,
    contentContainerStyle: [styles.content, isWideWeb && styles.contentWide],
    refreshControl: onRefresh ? (
      <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={theme.action} />
    ) : undefined,
    scrollEventThrottle: 100,
    onScroll: (
      event: import("react-native").NativeSyntheticEvent<import("react-native").NativeScrollEvent>,
    ) => {
      offset.current = event.nativeEvent.contentOffset.y;
    },
  };
  return (
    <View style={styles.frame}>
      {rows ? (
        <FlatList
          {...scrollProps}
          data={firstLoad ? [] : rows.data}
          keyExtractor={(item) => item.id}
          renderItem={({ item, index }) => rows.render(item, index)}
          ListHeaderComponent={header}
          ListFooterComponent={firstLoad ? null : <>{rows.tail}</>}
          initialNumToRender={6}
          maxToRenderPerBatch={5}
          windowSize={5}
        />
      ) : (
        <ScrollView {...scrollProps}>{header}</ScrollView>
      )}

      {save && !firstLoad ? (
        <View style={[styles.footer, { paddingBottom: 10 + bottom }]}>
          <View style={[styles.saveBar, isWideWeb && styles.saveWide]}>
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.saveNote, dirty && { color: theme.text }]}
            >
              {save.problem || (dirty ? "Cambios sin guardar" : "Todo guardado")}
            </Text>
            <Button
              title={save.title ?? "Guardar"}
              loading={save.saving}
              disabled={!dirty || !!save.problem || save.saving}
              onPress={save.onSave}
            />
          </View>
        </View>
      ) : null}
      {footer && !save && !isWideWeb ? (
        <View style={[styles.footer, { paddingBottom: 10 + bottom }]}>{footer}</View>
      ) : null}
    </View>
  );
}

export function Row({
  title,
  detail,
  icon,
  nested,
  trailing,
  action,
  disabled,
}: {
  title: string;
  detail?: string;
  icon?: IconName;
  /** Inside a group that already has its boxed icon: this one goes bare, under it. */
  nested?: boolean;
  trailing?: string;
  action?: () => void;
  disabled?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);

  const content = (
    <View style={styles.row}>
      {icon ? (
        <View style={[styles.symbol, nested && styles.symbolBare]}>
          <Icon name={icon} color={theme.action} size={nested ? 21 : 19} />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {trailing ? <Text style={styles.trailing}>{trailing}</Text> : null}
      {action ? <Icon name="chevronRight" color={theme.muted} size={20} /> : null}
    </View>
  );
  return action ? (
    <Pressable
      onPress={action}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.rowShell,
        hovered && { backgroundColor: theme.quietSurface },
        pressed && styles.pressed,
        disabled && { opacity: 0.45 },
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.rowShell}>{content}</View>
  );
}

export function Section({
  title,
  children,
  icon,
  disclosure,
  first,
  plain,
}: {
  title: string;
  children: ReactNode;
  icon?: IconName;
  disclosure?: { detail: string; expanded: boolean; onToggle: () => void };
  first?: boolean;
  plain?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);

  if (disclosure) {
    return (
      <View style={[styles.section, styles.sectionBody]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: disclosure.expanded }}
          onPress={disclosure.onToggle}
          style={({ pressed }) => [
            styles.rowShell,
            !disclosure.expanded && styles.disclosureClosed,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.row}>
            {icon ? (
              <View
                style={[styles.symbol, disclosure.expanded && { backgroundColor: theme.action }]}
              >
                <Icon
                  name={icon}
                  size={19}
                  color={disclosure.expanded ? theme.onAction : theme.action}
                />
              </View>
            ) : null}
            <View style={styles.rowText}>
              <Text style={styles.disclosureTitle}>{title}</Text>
              <Text style={styles.rowDetail}>{disclosure.detail}</Text>
            </View>
            <Icon
              name={disclosure.expanded ? "chevronUp" : "chevronDown"}
              color={theme.muted}
              size={20}
            />
          </View>
        </Pressable>
        {disclosure.expanded ? children : null}
      </View>
    );
  }

  return (
    <View style={first ? undefined : styles.section}>
      <View style={styles.sectionHeading}>
        {icon ? <Icon name={icon} size={19} color={theme.action} /> : null}
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
      </View>
      {plain ? children : <View style={styles.sectionBody}>{children}</View>}
    </View>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    back: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      marginBottom: 10,
      minHeight: 32,
    },
    backText: { color: theme.action, fontSize: 15, fontWeight: "600" },
    frame: { flex: 1, backgroundColor: theme.background },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 10,
      backgroundColor: theme.surface,
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    saveBar: { flexDirection: "row", alignItems: "center", gap: 12 },
    saveWide: { width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center", paddingHorizontal: 24 },
    saveNote: { flex: 1, color: theme.muted, fontSize: 14, lineHeight: 19 },
    page: { flex: 1, backgroundColor: theme.background },
    content: { padding: 16, paddingBottom: 42 },
    // Web layout: a centred page with room around it, like a back office.
    contentWide: {
      width: "100%",
      maxWidth: CONTENT_MAX,
      alignSelf: "center",
      paddingHorizontal: 40,
      paddingTop: 28,
    },
    // Same weight as ui-native LargeTitle so Tienda and Negocio read as one product (AG-24).
    title: {
      color: theme.text,
      fontWeight: "700",
      fontSize: 28,
      lineHeight: 38,
      letterSpacing: -0.5,
      marginTop: 4,
    },
    subtitle: {
      color: theme.muted,
      fontSize: 15,
      lineHeight: 22,
      marginTop: 7,
      marginBottom: 16,
      maxWidth: 480,
    },
    scope: { color: theme.muted, fontSize: 13, marginBottom: 10 },
    messageRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    message: {
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 16,
      gap: 12,
      marginTop: 8,
      marginBottom: 12,
    },
    error: { color: theme.error, flex: 1, fontSize: 14, lineHeight: 20 },
    empty: { textAlign: "center", color: theme.muted, fontSize: 14, lineHeight: 20 },
    placeholder: { marginTop: 14 },
    form: { width: "100%", maxWidth: 720 },
    section: { marginTop: 14 },
    symbol: {
      width: 36,
      height: 36,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.quietSurface,
    },
    symbolBare: { backgroundColor: "transparent" },
    sectionHeading: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 9 },
    emptyState: { alignItems: "center", gap: 10, paddingVertical: 14 },
    sectionTitle: { color: theme.text, fontWeight: "700", fontSize: 17, flex: 1 },
    disclosureTitle: { color: theme.text, fontWeight: "700", fontSize: 16 },
    disclosureClosed: { borderBottomWidth: 0 },
    sectionBody: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 14,
      overflow: "hidden",
    },
    rowShell: {
      minHeight: 56,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      justifyContent: "center",
    },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    rowText: { flex: 1, gap: 4 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    rowDetail: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    trailing: { color: theme.text, fontSize: 14, fontWeight: "500", flexShrink: 1 },
    pressed: { backgroundColor: theme.quietSurface },
  });
