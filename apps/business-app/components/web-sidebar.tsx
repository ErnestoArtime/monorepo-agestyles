import { StoreAvatar } from "./store-avatar";
import { AppVersion } from "@agestyles/app-updates";
// REVISIÓN PRECISA (2026-11-22, commit deb0e37 del monorepo):
// Este archivo es el sidebar REAL de Negocio. NO es Next.js ni Tailwind:
// es React Native + Expo Router + StyleSheet + tokens de
// @agestyles/design-tokens, con <Icon name="…"> de @agestyles/icons
// (lucide-react solo vive dentro de packages/icons, nunca se importa
// directo en una app) y SearchField de @agestyles/ui-native.
// Cambios del reel de Memorisely aplicados aquí, sin tocar el resto:
//  - colapsable 260 → 72 px, solo iconos, con accessibilityLabel;
//  - búsqueda arriba con SearchField, cableada: pasa el texto como
//    parámetro q a Productos (app/(tabs)/products.tsx lo lee con
//    useLocalSearchParams y filtra por título o SKU);
//  - badge rojo (theme.error + theme.onError) a la derecha de
//    Notificaciones, con el unreadCount real que ya existía;
//  - NO se añaden Ajustes ni Soporte: esas rutas no existen en el repo.
//  - NO se añade badge de Pedidos: no hay contador reutilizable
//    (openOrders es local del Resumen, con tope de 50).
// Móvil: este sidebar solo se monta en web ancha (app/_layout.tsx:
// isWideWeb y vendedor/admin); en móvil Negocio usa la tab bar.
import { NotificationBell, useOptionalNotifications } from "@agestyles/features-notifications";
import { Icon, type IconName } from "@agestyles/icons";
import { SearchField } from "@agestyles/ui-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BrandLockup } from "./brand-lockup";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { ADMIN_BAR } from "../lib/admin-bar";
import { hasPermission } from "../lib/permissions";
import { memberDisplayName, memberRoleLabel } from "../lib/roles";
import { useCommissionAccess } from "../hooks/use-commission-access";
import { usePlan } from "../hooks/use-plan";
import type { ModuleKey } from "@agestyles/api-client/plans";

type Item = {
  label: string;
  icon: IconName;
  href: string;
  match: (path: string) => boolean;
  /** Solo si hay un contador real detrás. No inventes insignias. */
  badge?: number;
  /** Module of the store's plan this entry belongs to (AG-82); hidden when not included. */
  module?: ModuleKey;
};

/**
 * Side menu of Negocio in a wide browser, like any web back office: every section is one
 * click away instead of behind the tab bar and «Más». Permissions decide what is listed;
 * the server still enforces them.
 */
export function WebSidebar({
  variant = "side",
  onNavigate,
}: {
  /** `drawer`: the same menu inside the phone's slide-in panel (no collapsing, closes on use). */
  variant?: "side" | "drawer";
  onNavigate?: () => void;
} = {}) {
  const theme = useBusinessTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const { seller, sellers, member, logout } = useBusiness();
  const plan = usePlan();
  const commissions = useCommissionAccess();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const { admin } = useAdmin();
  const isDrawer = variant === "drawer";
  const [collapsedState, setCollapsed] = useState(false);
  const collapsed = isDrawer ? false : collapsedState;
  const go = (href: Href | string) => {
    onNavigate?.();
    router.push(href as Href);
  };
  const [query, setQuery] = useState("");

  // Atajo web: Ctrl/Cmd+K o "/" enfoca la búsqueda, Esc la suelta.
  // (En React Native no hay ref de foco verificada en SearchField, por
  // eso el atajo solo limpia/enfoca cuando el campo lo permite; en web
  // el input nativo recibe el foco con el listener de abajo.)
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('input[aria-label="Buscar en Negocio"]')?.focus();
      } else if (event.key === "/" && !typing) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('input[aria-label="Buscar en Negocio"]')?.focus();
      } else if (event.key === "Escape") {
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onSubmitSearch = () => {
    // La búsqueda pasa el texto por ruta: Productos lee q con
    // useLocalSearchParams y filtra por título o SKU.
    if (!query.trim()) return;
    go({ pathname: "/(tabs)/products", params: { q: query.trim() } } as unknown as Href);
  };

  const storeGroups: { title?: string; items: Item[] }[] = [
    {
      items: [
        { label: "Resumen", icon: "home", href: "/(tabs)", match: (p) => p === "/" || p === "" },
        ...(hasPermission(member, "products")
          ? [
              {
                label: "Productos",
                icon: "package" as IconName,
                href: "/(tabs)/products",
                match: (p: string) => p.startsWith("/products") || p.startsWith("/product-new"),
              },
            ]
          : []),
        ...(hasPermission(member, "inventory_items")
          ? [
              {
                label: "Inventario",
                icon: "warehouse" as IconName,
                href: "/(tabs)/inventory",
                match: (p: string) => p.startsWith("/inventory"),
              },
            ]
          : []),
        ...(hasPermission(member, "products")
          ? [
              {
                label: "Agotados y avisos",
                icon: "bell" as IconName,
                href: "/store-restock",
                match: (p: string) => p.startsWith("/store-restock"),
              },
            ]
          : []),
        {
          label: "Movimientos",
          icon: "refresh",
          href: "/movements",
          match: (p) => p.startsWith("/movements"),
        },
        ...(hasPermission(member, "orders")
          ? [
              {
                label: "Pedidos",
                icon: "list" as IconName,
                href: "/(tabs)/orders",
                match: (p: string) => p.startsWith("/orders"),
              },
            ]
          : []),
        ...(member?.is_owner || hasPermission(member, "orders")
          ? [
              {
                label: "Análisis",
                module: "analytics" as ModuleKey,
                icon: "chart" as IconName,
                href: "/analytics",
                match: (p: string) => p.startsWith("/analytics"),
              },
            ]
          : []),
        ...(commissions
          ? [
              {
                label: "Comisiones",
                module: "sales_agents" as ModuleKey,
                icon: "creditCard" as IconName,
                href: "/commissions",
                match: (p: string) => p.startsWith("/commissions") || p.startsWith("/agent-sale"),
              },
            ]
          : []),
      ],
    },
    {
      title: "Tienda",
      items: [
        ...(member?.is_owner
          ? [
              {
                label: "Configurar mi tienda",
                icon: "list" as IconName,
                href: "/store-setup",
                match: (p: string) => p === "/store-setup",
              },
            ]
          : []),
        {
          label: "Mi plan",
          icon: "creditCard",
          href: "/my-plan",
          match: (p) => p.startsWith("/my-plan"),
        },
        {
          label: "Perfil de la tienda",
          icon: "store",
          href: "/store-profile",
          match: (p) => p.startsWith("/store-profile"),
        },
        {
          label: "Información de la tienda",
          icon: "mapPin",
          href: "/store-info",
          match: (p) => p.startsWith("/store-info"),
        },
        {
          label: "Entrega a domicilio",
          module: "delivery" as ModuleKey,
          icon: "truck",
          href: "/store-delivery",
          match: (p) => p.startsWith("/store-delivery"),
        },
        {
          label: "Moneda y tasa",
          icon: "creditCard",
          href: "/store-currency",
          match: (p) => p.startsWith("/store-currency"),
        },
        {
          label: "Compartir mi tienda",
          icon: "share",
          href: "/store-share",
          match: (p) => p.startsWith("/store-share"),
        },
        {
          label: "Mi dirección web",
          module: "subdomain" as ModuleKey,
          icon: "share",
          href: "/store-subdomain",
          match: (p) => p.startsWith("/store-subdomain"),
        },
        {
          label: "Cupones",
          module: "coupons" as ModuleKey,
          icon: "tag",
          href: "/store-coupons",
          match: (p) => p.startsWith("/store-coupons"),
        },
        {
          label: "Diseño de mi tienda",
          module: "store_design" as ModuleKey,
          icon: "store",
          href: "/store-template",
          match: (p) => p.startsWith("/store-template"),
        },
        {
          label: "Portada de mi tienda",
          icon: "home",
          href: "/store-home",
          match: (p) => p.startsWith("/store-home"),
        },
        {
          label: "Secciones de mi tienda",
          icon: "list",
          href: "/store-sections",
          match: (p) => p.startsWith("/store-sections"),
        },
        {
          label: "Solicitar categoría",
          icon: "plus",
          href: "/category-requests",
          match: (p) => p.startsWith("/category-requests"),
        },
        ...(hasPermission(member, "products", "edit")
          ? [
              {
                label: "Importar catálogo",
                module: "catalog_import" as ModuleKey,
                icon: "boxes" as IconName,
                href: "/catalog-import",
                match: (p: string) => p.startsWith("/catalog-import"),
              },
            ]
          : []),
        ...(member?.is_owner || member?.permissions?.members === "manage"
          ? [
              {
                label: "Equipo y permisos",
                icon: "shieldCheck" as IconName,
                href: "/(tabs)/team",
                match: (p: string) => p.startsWith("/team"),
              },
            ]
          : []),
        {
          label: "Notificaciones",
          icon: "bell",
          href: "/notifications",
          match: (p) => p.startsWith("/notifications"),
          badge: unread,
        },
        {
          label: "Avisos",
          icon: "settings",
          href: "/notification-preferences",
          match: (p) => p.startsWith("/notification-preferences"),
        },
        {
          label: "Más opciones",
          icon: "more",
          href: "/(tabs)/more",
          match: (p) => p.startsWith("/more"),
        },
      ],
    },
  ];
  const adminGroup: { items: Item[] } = {
    items: [
      {
        label: "Resumen",
        icon: "chart",
        href: "/admin/resumen",
        match: (p) => p.startsWith("/admin/resumen"),
      },
      {
        label: "Avisos",
        icon: "bell",
        href: "/admin/avisos",
        match: (p) => p.startsWith("/admin/avisos"),
      },
      {
        label: "Usuarios",
        icon: "userCircle",
        href: "/admin/usuarios",
        match: (p) => p.startsWith("/admin/usuarios"),
      },
      {
        label: "Tiendas",
        icon: "store",
        href: "/admin/tiendas",
        match: (p) => p.startsWith("/admin/tiendas") || p.startsWith("/admin/tienda-info"),
      },
      {
        label: "Pedidos del marketplace",
        icon: "list",
        href: "/admin/pedidos",
        match: (p) => p.startsWith("/admin/pedidos"),
      },
      {
        label: "Direcciones",
        icon: "share",
        href: "/admin/subdominios",
        match: (p) => p.startsWith("/admin/subdominios"),
      },
      {
        label: "Planes",
        icon: "creditCard",
        href: "/admin/planes",
        match: (p) => p.startsWith("/admin/planes"),
      },
      {
        label: "Entregas",
        icon: "truck",
        href: "/admin/entregas",
        match: (p) => p.startsWith("/admin/entregas"),
      },
      {
        label: "Moneda",
        icon: "creditCard",
        href: "/admin/moneda",
        match: (p) => p.startsWith("/admin/moneda"),
      },
      {
        label: "Productos en revisión",
        icon: "shieldCheck",
        href: "/admin/revision",
        match: (p) => p.startsWith("/admin/revision"),
      },
      {
        label: "Portada de la Tienda",
        icon: "home",
        href: "/admin/portada",
        match: (p) => p.startsWith("/admin/portada"),
      },
      {
        label: "Codificadores",
        icon: "tag",
        href: "/admin/codificadores",
        match: (p) => p.startsWith("/admin/codificadores"),
      },
      {
        label: "Solicitudes de categoría",
        icon: "boxes",
        href: "/admin/categorias",
        match: (p) => p.startsWith("/admin/categorias"),
      },
      {
        label: "Mantenimiento",
        icon: "settings",
        href: "/admin/mantenimiento",
        match: (p) => p.startsWith("/admin/mantenimiento"),
      },
    ],
  };
  // The store sections need a selected store; the administration needs an administrator. With both,
  // the menu shows one at a time and says which: mixed in one list it was not clear whether a
  // section was about the own store or about the whole marketplace (AG-185).
  const both = Boolean(seller && admin);
  const inAdmin = pathname.startsWith("/admin");
  const [picked, setPicked] = useState<"store" | "admin">(inAdmin ? "admin" : "store");
  // Opening a page shows its own part of the menu.
  useEffect(() => setPicked(inAdmin ? "admin" : "store"), [inAdmin]);
  const zone = both ? picked : admin ? "admin" : "store";
  const groups = zone === "admin" ? [{ items: adminGroup.items }] : storeGroups;
  const accountName =
    memberDisplayName(member) === "Tu cuenta" && admin
      ? [admin.first_name, admin.last_name].filter(Boolean).join(" ") || admin.email
      : memberDisplayName(member);
  const accountRole = [admin ? "Superadministrador" : null, seller ? memberRoleLabel(member) : null]
    .filter(Boolean)
    .join(" · ");
  const accountEmail = member?.member?.email ?? admin?.email ?? "";

  return (
    <View
      style={[
        styles.sidebar,
        collapsed && styles.sidebarCollapsed,
        isDrawer && [styles.sidebarDrawer, { paddingTop: insets.top + 12 }],
      ]}
      role="navigation"
      accessibilityLabel="Menú de Negocio"
    >
      {isDrawer && inAdmin ? (
        // The clock stays light while the administration is open: this keeps it readable here.
        <View
          pointerEvents="none"
          style={[styles.clock, { height: insets.top, backgroundColor: ADMIN_BAR.background }]}
        />
      ) : null}
      <View style={styles.top}>
        {collapsed ? null : <BrandLockup />}
        {isDrawer ? null : (
          <Pressable
            onPress={() => setCollapsed((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={collapsed ? "Expandir menú" : "Colapsar menú"}
            style={({ hovered }: { hovered?: boolean }) => [
              styles.collapseButton,
              hovered && { backgroundColor: theme.quietSurface },
            ]}
          >
            {/* No hay chevronLeft en @agestyles/icons: se usan arrowLeft/arrowRight. */}
            <Icon name={collapsed ? "arrowRight" : "arrowLeft"} size={18} color={theme.muted} />
          </Pressable>
        )}
        {collapsed || zone === "admin" ? null : (
          <NotificationBell onPress={() => go("/notifications")} />
        )}
      </View>
      {both ? (
        <View
          accessibilityRole="tablist"
          style={[styles.zones, collapsed && styles.zonesCollapsed]}
        >
          {(["store", "admin"] as const).map((key) => {
            const selected = zone === key;
            const label = key === "admin" ? "Administración" : "Mi tienda";
            const ink = !selected ? theme.muted : key === "admin" ? ADMIN_BAR.text : theme.onAction;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
                onPress={() => setPicked(key)}
                style={[
                  styles.zone,
                  collapsed && styles.zoneCollapsed,
                  selected && {
                    backgroundColor: key === "admin" ? ADMIN_BAR.background : theme.action,
                  },
                ]}
              >
                <Icon name={key === "admin" ? "shieldCheck" : "store"} size={17} color={ink} />
                {collapsed ? null : (
                  <Text style={[styles.zoneText, { color: ink }]} numberOfLines={1}>
                    {label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {zone === "admin" && !collapsed ? (
        <View style={styles.adminCard}>
          <View style={styles.adminMark}>
            <Icon name="shieldCheck" size={19} color={ADMIN_BAR.background} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.adminName}>Administración de AgeStyles</Text>
            <Text style={styles.adminNote}>Afecta a todas las tiendas</Text>
          </View>
        </View>
      ) : null}
      {collapsed || zone === "admin" ? null : (
        <View style={styles.searchWrap}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar en Negocio"
            accessibilityLabel="Buscar en Negocio"
            returnKeyType="search"
            onSubmitEditing={onSubmitSearch}
          />
        </View>
      )}
      {seller && zone === "store" && !collapsed ? (
        <Pressable
          onPress={() => go("/(tabs)/more")}
          accessibilityRole="button"
          accessibilityLabel={
            sellers.length > 1 ? `Tienda ${seller?.name ?? ""}, cambiar de tienda` : "Tu tienda"
          }
          style={({ hovered }: { hovered?: boolean }) => [
            styles.store,
            hovered && { backgroundColor: theme.selectedSurface },
          ]}
        >
          <StoreAvatar name={seller.name} logo={seller.logo} size={34} />
          <View style={styles.flex}>
            <Text style={styles.storeName} numberOfLines={1}>
              {seller?.name ?? "Tienda"}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {seller?.handle ? `@${seller.handle}` : "AgeStyles"}
              {sellers.length > 1 ? " · cambiar" : ""}
            </Text>
          </View>
          {sellers.length > 1 ? <Icon name="chevronDown" size={16} color={theme.muted} /> : null}
        </Pressable>
      ) : null}
      {/* A new list for each part of the menu, so it always opens at the top. */}
      <ScrollView key={zone} style={styles.flex} contentContainerStyle={styles.groups}>
        {groups.map((group, index) => (
          <View key={group.title ?? index} style={styles.group}>
            {group.title && !collapsed ? <Text style={styles.heading}>{group.title}</Text> : null}
            {group.items
              .filter((item) => !item.module || plan.has(item.module))
              .map((item) => {
                const active = item.match(pathname);
                const badge = item.badge ?? 0;
                return (
                  <Pressable
                    key={item.href}
                    onPress={() => go(item.href)}
                    accessibilityRole="link"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={
                      collapsed
                        ? badge > 0
                          ? `${item.label}, ${badge} sin leer`
                          : item.label
                        : undefined
                    }
                    style={({ hovered }: { hovered?: boolean }) => [
                      styles.item,
                      isDrawer && styles.itemTouch,
                      collapsed && styles.itemCollapsed,
                      active && styles.itemActive,
                      hovered && !active && { backgroundColor: theme.quietSurface },
                    ]}
                  >
                    <View>
                      <Icon
                        name={item.icon}
                        size={18}
                        color={active ? theme.action : theme.muted}
                      />
                      {collapsed && badge > 0 ? <View style={styles.badgeDot} /> : null}
                    </View>
                    {collapsed ? null : (
                      <>
                        <Text
                          style={[styles.itemText, active && styles.itemTextActive]}
                          numberOfLines={1}
                        >
                          {item.label}
                        </Text>
                        {badge > 0 ? (
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>
                              {badge > 99 ? "99+" : String(badge)}
                            </Text>
                          </View>
                        ) : null}
                      </>
                    )}
                  </Pressable>
                );
              })}
          </View>
        ))}
        {!collapsed && <AppVersion />}
      </ScrollView>
      <View style={styles.bottom}>
        <View
          style={[styles.account, collapsed && styles.accountCollapsed]}
          accessibilityLabel={`Sesión de ${accountName}, ${accountRole}`}
        >
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{accountName.slice(0, 1).toUpperCase()}</Text>
          </View>
          {collapsed ? null : (
            <View style={styles.flex}>
              <Text style={styles.storeName} numberOfLines={1}>
                {accountName}
              </Text>
              <Text style={styles.muted} numberOfLines={1}>
                {accountRole}
                {accountEmail ? ` · ${accountEmail}` : ""}
              </Text>
            </View>
          )}
        </View>
        <Pressable
          onPress={() => go("/tienda")}
          accessibilityRole="link"
          accessibilityLabel={collapsed ? "Comprar en AgeStyles" : undefined}
          style={[styles.item, collapsed && styles.itemCollapsed]}
        >
          <Icon name="shoppingBag" size={18} color={theme.muted} />
          {collapsed ? null : <Text style={styles.itemText}>Comprar en AgeStyles</Text>}
        </Pressable>
        <Pressable
          onPress={async () => {
            onNavigate?.();
            await logout();
            router.replace("/entrada" as Href);
          }}
          accessibilityRole="button"
          accessibilityLabel={collapsed ? "Cerrar sesión" : undefined}
          style={[styles.item, collapsed && styles.itemCollapsed]}
        >
          <Icon name="arrowLeft" size={18} color={theme.muted} />
          {collapsed ? null : <Text style={styles.itemText}>Cerrar sesión</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    zones: {
      flexDirection: "row",
      gap: 4,
      marginTop: 12,
      padding: 4,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    zonesCollapsed: { flexDirection: "column" },
    zone: {
      flexGrow: 1,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 8,
      borderRadius: 9,
    },
    zoneCollapsed: { paddingHorizontal: 0 },
    zoneText: { flexShrink: 1, fontSize: 13, fontWeight: "700" },
    adminCard: {
      marginTop: 12,
      marginBottom: 8,
      padding: 12,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: ADMIN_BAR.background,
    },
    adminMark: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: ADMIN_BAR.accent,
    },
    adminName: { color: ADMIN_BAR.text, fontSize: 15, fontWeight: "600" },
    adminNote: { color: ADMIN_BAR.accent, fontSize: 12, marginTop: 2 },
    sidebar: {
      width: 260,
      backgroundColor: theme.surface,
      borderRightColor: theme.border,
      borderRightWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 12,
      paddingTop: 16,
      paddingBottom: 12,
    },
    clock: { position: "absolute", top: 0, left: 0, right: 0 },
    sidebarCollapsed: { width: 72, paddingHorizontal: 8 },
    sidebarDrawer: { width: "100%", flex: 1, borderRightWidth: 0 },
    collapseButton: {
      width: 36,
      height: 36,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
    },
    searchWrap: { marginTop: 12 },
    itemCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
    accountCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
    badge: {
      minWidth: 20,
      height: 20,
      paddingHorizontal: 6,
      borderRadius: 10,
      backgroundColor: theme.error,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeText: { color: theme.onError, fontSize: 11, fontWeight: "700" },
    badgeDot: {
      position: "absolute",
      top: -2,
      right: -4,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.error,
    },
    top: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 8,
      minHeight: 44,
    },
    store: {
      marginTop: 14,
      marginBottom: 8,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    storeName: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 12, marginTop: 2 },
    flex: { flex: 1 },
    groups: { gap: 14, paddingVertical: 6 },
    group: { gap: 2 },
    heading: {
      color: theme.muted,
      fontSize: 12,
      fontWeight: "600",
      textTransform: "uppercase",
      letterSpacing: 0.6,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    item: {
      minHeight: 40,
      borderRadius: 8,
      paddingHorizontal: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    itemTouch: { minHeight: 46 },
    itemActive: { backgroundColor: theme.selectedSurface },
    itemText: { flex: 1, color: theme.text, fontSize: 14 },
    itemTextActive: { color: theme.action, fontWeight: "600" },
    account: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    avatar: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: theme.selectedSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: { color: theme.action, fontSize: 15, fontWeight: "700" },
    bottom: {
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: 8,
      gap: 2,
    },
  });
