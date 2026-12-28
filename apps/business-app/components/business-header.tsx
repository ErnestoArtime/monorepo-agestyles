import { NotificationBell, NotificationsProvider } from "@agestyles/features-notifications";
import { Icon } from "@agestyles/icons";
import { usePathname, useRouter, type Href } from "expo-router";
import { useMemo, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { toFetcher } from "../lib/notifications";
import { ADMIN_BAR } from "../lib/admin-bar";
import { MenuButton } from "./mobile-menu";

/**
 * Bar of every page on phones. Above the title it says where the person is: in one store, or in
 * the administration of the whole marketplace.
 */
export function BusinessHeader({
  title,
  zone = "store",
  back = false,
  children,
}: {
  title?: string;
  zone?: "store" | "admin";
  /** Pages opened from another one: an arrow to return, and the menu moves to the right (AG-210). */
  back?: boolean;
  children?: ReactNode;
}) {
  const theme = useBusinessTheme();
  const router = useRouter();
  const { seller, sellers } = useBusiness();
  const { admin, adminRequest } = useAdmin();
  const pathname = usePathname();
  const fetcher = useMemo(() => toFetcher(adminRequest), [adminRequest]);
  const { top, left, right } = useSafeAreaInsets();
  const inAdmin = zone === "admin";
  const home = (inAdmin ? "/admin/tiendas" : "/(tabs)") as Href;
  const ink = inAdmin ? ADMIN_BAR.text : theme.text;
  // With a single store and nothing else to confuse it with, its name would only add noise.
  const place = inAdmin
    ? "Administración de AgeStyles"
    : seller && (admin || sellers.length > 1)
      ? seller.name
      : null;
  const placeInk = inAdmin ? ADMIN_BAR.accent : theme.muted;
  return (
    <View
      style={{
        paddingTop: Platform.OS === "web" ? 0 : top,
        paddingLeft: left,
        paddingRight: right,
        backgroundColor: inAdmin ? ADMIN_BAR.background : theme.surface,
      }}
    >
      <View
        style={[styles.row, { borderBottomColor: inAdmin ? ADMIN_BAR.background : theme.border }]}
      >
        {back ? (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace(home))}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            hitSlop={6}
            style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
          >
            <Icon name="arrowLeft" size={24} color={ink} />
          </Pressable>
        ) : (
          <MenuButton color={ink} />
        )}
        <View style={styles.copy}>
          {place ? (
            <View style={styles.place}>
              <Icon name={inAdmin ? "shieldCheck" : "store"} size={13} color={placeInk} />
              <Text style={[styles.placeText, { color: placeInk }]} numberOfLines={1}>
                {place}
              </Text>
            </View>
          ) : null}
          {children ?? (
            <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>
              {title}
            </Text>
          )}
        </View>
        <View style={styles.bell}>
          {inAdmin ? (
            // Its own count: the store's notices are not the administration's (AG-201).
            <NotificationsProvider
              scope="admin"
              fetcher={fetcher}
              enabled={Boolean(admin)}
              identity={`${admin?.id ?? ""}:${pathname === "/admin/avisos"}`}
            >
              <NotificationBell ink={ink} onPress={() => router.navigate("/admin/avisos")} />
            </NotificationsProvider>
          ) : (
            <NotificationBell ink={ink} onPress={() => router.navigate("/notifications")} />
          )}
        </View>
        {back ? <MenuButton color={ink} /> : null}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 60,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0, paddingHorizontal: 8 },
  place: { flexDirection: "row", alignItems: "center", gap: 5 },
  placeText: { flexShrink: 1, fontSize: 12, fontWeight: "600" },
  title: { fontSize: 20, fontWeight: "600" },
  back: { height: 48, width: 48, alignItems: "center", justifyContent: "center", marginLeft: 4 },
  bell: { width: 56, alignItems: "center" },
});
