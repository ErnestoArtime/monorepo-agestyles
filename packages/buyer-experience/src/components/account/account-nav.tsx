import { unreadLabel } from "@agestyles/api-client/notifications";
import { palette, colors as tokens } from "@agestyles/design-tokens";
import { useOptionalNotifications } from "@agestyles/features-notifications";
import { Icon, type IconName } from "@agestyles/icons";
import { useToast } from "@agestyles/ui-native";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { buyerHref } from "../../config";
import { Colors } from "../../constants/theme";
import { useCustomer } from "../../context/customer-context";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { useResponsive } from "../../hooks/use-responsive";
import { Button } from "../ui/button";

export type AccountPage =
  "resumen" | "datos" | "direcciones" | "pedidos" | "avisos" | "preferencias";

const ACCOUNT = "/(drawer)/(tabs)/account";
const section = (seccion?: string) =>
  buyerHref({ pathname: ACCOUNT, params: seccion ? { seccion } : {} });
const PAGES: { value: AccountPage; label: string; icon: IconName; href: () => Href }[] = [
  { value: "resumen", label: "Resumen", icon: "home", href: () => section() },
  { value: "datos", label: "Datos personales", icon: "user", href: () => section("datos") },
  {
    value: "direcciones",
    label: "Direcciones de entrega",
    icon: "mapPin",
    href: () => section("direcciones"),
  },
  {
    value: "pedidos",
    label: "Mis pedidos",
    icon: "package",
    href: () => buyerHref(`${ACCOUNT}/orders`),
  },
  {
    value: "avisos",
    label: "Avisos",
    icon: "bell",
    href: () => buyerHref("/notifications"),
  },
  {
    value: "preferencias",
    label: "Preferencias de avisos",
    icon: "settings",
    href: () => buyerHref("/notification-preferences"),
  },
];

/** The pages of the account, the same in each of them (wide browsers only). */
export function AccountNav({
  page,
  onOpen,
}: {
  page: AccountPage;
  onOpen?: (page: string) => boolean;
}) {
  const { customer } = useCustomer();
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  if (!customer || !isWideWeb) return null;
  return (
    <View
      style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
    >
      <View style={styles.identityRow}>
        <View style={styles.flex}>
          <AccountIdentity />
        </View>
        <SignOutButton />
      </View>
      <View style={styles.list} role="navigation" accessibilityLabel="Secciones de tu cuenta">
        {PAGES.map(({ value, label, icon, href }) => (
          <AccountLink
            key={value}
            icon={icon}
            label={label}
            active={page === value}
            badge={value === "avisos" ? unread : 0}
            onPress={() => {
              if (page !== value && !onOpen?.(value)) router.push(href());
            }}
          />
        ))}
      </View>
    </View>
  );
}

export function AccountLink({
  icon,
  label,
  active = false,
  badge = 0,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={badge ? unreadLabel(badge) : label}
      accessibilityState={{ selected: active }}
      aria-current={active ? "page" : undefined}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.link,
        (hovered || pressed || active) && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <Icon name={icon} size={18} color={active ? colors.tint : colors.icon} />
      <Text
        numberOfLines={isWideWeb ? 1 : undefined}
        style={[
          styles.linkText,
          !isWideWeb && styles.flex,
          { color: colors.text },
          active && styles.linkActive,
        ]}
      >
        {label}
      </Text>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.error }]}>
          <Text style={[styles.badgeText, { color: colors.onError }]}>
            {badge > 99 ? "99+" : badge}
          </Text>
        </View>
      ) : isWideWeb ? null : (
        <Icon name="chevronRight" size={16} color={colors.icon} />
      )}
    </Pressable>
  );
}

function initials(name: string, email: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length ? parts.slice(0, 2).map((p) => p[0]) : [email[0] ?? "?"];
  return letters.join("").toUpperCase();
}

export function AccountIdentity() {
  const { customer } = useCustomer();
  if (!customer) return null;
  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ");
  return (
    <View style={styles.identity}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(name, customer.email)}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={styles.name} numberOfLines={1}>
          {name || "Tu cuenta"}
        </Text>
        <Text style={styles.email} numberOfLines={1}>
          {customer.email}
        </Text>
      </View>
    </View>
  );
}

export function SignOutButton() {
  const { logout } = useCustomer();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      title="Cerrar sesión"
      variant="secondary"
      loading={busy}
      onPress={() => {
        setBusy(true);
        logout()
          .catch(() => toast.show("No se pudo cerrar sesión. Comprueba tu conexión.", "error"))
          .finally(() => setBusy(false));
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 12, gap: 10 },
  identityRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  list: { flexDirection: "row", flexWrap: "wrap", gap: 3 },
  link: {
    minHeight: 48,
    paddingHorizontal: 10,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  linkText: { fontSize: 15 },
  linkActive: { fontWeight: "700" },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 12, fontWeight: "700" },
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: palette.nightBlue,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.nightBlueHover,
  },
  avatarText: { color: palette.white, fontSize: 16, fontWeight: "700" },
  name: { color: palette.white, fontSize: 19, fontWeight: "700" },
  email: { color: tokens.dark.action, fontSize: 13, marginTop: 4 },
});
