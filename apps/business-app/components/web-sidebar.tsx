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
//  - búsqueda arriba con SearchField: primero las secciones y ajustes
//    que coinciden (lib/section-search) y luego pasa el texto como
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
import { useThemePreference } from "@agestyles/buyer-experience/context/theme-preference";
import { Icon, type IconName } from "@agestyles/icons";
import { SearchField } from "@agestyles/ui-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BrandLockup } from "./brand-lockup";
import { useAdmin } from "../context/admin-context";
import { isStoreBlocked, useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { ADMIN_BAR } from "../lib/admin-bar";
import { hasPermission } from "../lib/permissions";
import { findSections } from "../lib/section-search";
import { pendingCount } from "../lib/admin-pending";
import { useAdminPending } from "../hooks/use-admin-pending";
import { ADMIN_SECTIONS, storeSections, type AppSection } from "../lib/sections";
import { memberDisplayName, memberRoleLabel } from "../lib/roles";
import { useCommissionAccess } from "../hooks/use-commission-access";
import { useLeavePage } from "../hooks/use-leave-guard";
import { useStoreUnread } from "../hooks/use-store-unread";
import { usePilotPages } from "../hooks/use-pilot-pages";
import { usePlan } from "../hooks/use-plan";
import { useSwitchStore } from "../hooks/use-switch-store";
import { useSalesQueue } from "../context/sales-queue";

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
  const { seller, sellers, member, logout, loading } = useBusiness();
  const plan = usePlan();
  const commissions = useCommissionAccess();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const { others: elsewhere, unread: storeUnread } = useStoreUnread();
  const { admin } = useAdmin();
  const isDrawer = variant === "drawer";
  const [collapsedState, setCollapsed] = useState(false);
  const collapsed = isDrawer ? false : collapsedState;
  const mayLeave = useLeavePage();
  const { confirmLeaving } = useSalesQueue();
  const go = async (href: Href | string) => {
    onNavigate?.();
    if (await mayLeave()) router.push(href as Href);
  };
  const [query, setQuery] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [storesOpen, setStoresOpen] = useState(false);
  const switchStore = useSwitchStore();
  const otherStores = sellers.filter(
    ({ id, status }) => id !== seller?.id && status !== "terminated",
  );
  // «Más» has them on phones; here there is no other way to them.
  const pilot = usePilotPages(!isDrawer);
  const activeItem = useRef<View>(null);
  // Where the header ends: the options of the account float from there, over the rest.
  const [headerEnd, setHeaderEnd] = useState(0);
  useEffect(() => {
    if (!accountOpen || Platform.OS !== "web") return;
    const outside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[aria-label="Menú de Negocio"]')) setAccountOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [accountOpen]);
  const signOut = async () => {
    onNavigate?.();
    if (!(await mayLeave()) || !(await confirmLeaving("session"))) return;
    await logout();
    router.replace("/entrada" as Href);
  };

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
        setStoresOpen(false);
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const searchProducts = () => {
    // La búsqueda pasa el texto por ruta: Productos lee q con
    // useLocalSearchParams y filtra por título o SKU.
    if (!query.trim()) return;
    setQuery("");
    void go({ pathname: "/(tabs)/products", params: { q: query.trim() } } as unknown as Href);
  };

  // The store sections need a selected store; the administration needs an administrator. With both,
  // the menu shows one at a time and says which: mixed in one list it was not clear whether a
  // section was about the own store or about the whole marketplace (AG-185).
  // Who entered by the administration and has stores sees the way to them too (AG-301).
  const both = Boolean(admin && (seller || sellers.some((entry) => !isStoreBlocked(entry))));
  const inAdmin = pathname.startsWith("/admin");
  const [picked, setPicked] = useState<"store" | "admin">(inAdmin ? "admin" : "store");
  // Opening a page shows its own part of the menu.
  useEffect(() => setPicked(inAdmin ? "admin" : "store"), [inAdmin]);
  const zone = seller && both ? picked : admin ? "admin" : "store";
  const waiting = useAdminPending(zone === "admin", pathname);
  const extra: AppSection[] = [
    ...(pilot.pos
      ? [
          {
            label: "Punto de venta",
            module: "pos" as const,
            icon: "scan" as const,
            href: "/pos",
            match: (path: string) => path === "/pos",
          },
        ]
      : []),
    ...(pilot.purchases
      ? [
          {
            label: "Compras y proveedores",
            icon: "shoppingCart" as const,
            href: "/purchases",
            match: (path: string) => path === "/purchases",
          },
        ]
      : []),
  ];
  const groups = (zone === "admin" ? ADMIN_SECTIONS : storeSections(member, commissions))
    .map((group) => ({
      ...group,
      items: [...group.items, ...(group.title === "Existencias y ventas" ? extra : [])].filter(
        (item) => !item.module || plan.has(item.module),
      ),
    }))
    .filter((group) => group.items.length);
  const groupPending = ({ items }: (typeof groups)[number]) =>
    items.reduce((total, item) => total + pendingCount(waiting, item.pending), 0);
  // A setting is looked for by its name or by what people call it, before the products (AG-257).
  const searching = zone === "store" && !collapsed && query.trim().length > 1;
  const found = searching
    ? findSections(
        groups.flatMap(({ items }) => items),
        query,
      )
    : [];
  const openFound = (href: string) => {
    setQuery("");
    void go(href);
  };
  // The first group is always open; of the rest, the one of the page on screen (AG-210).
  const here = groups.find((group) => group.items.some((item) => item.match(pathname)))?.title;
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => setOpened(null), [here, zone]);
  // The open section may be below the fold of a low screen (AG-304).
  useEffect(() => {
    if (Platform.OS !== "web") return;
    (activeItem.current as unknown as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
  }, [here, opened, pathname, zone, collapsed]);
  const accountName =
    memberDisplayName(member) === "Tu cuenta" && admin
      ? [admin.first_name, admin.last_name].filter(Boolean).join(" ") || admin.email
      : memberDisplayName(member);
  const accountRole = [admin ? "Superadministrador" : null, seller ? memberRoleLabel(member) : null]
    .filter(Boolean)
    .join(" · ");
  const accountEmail = member?.member?.email ?? admin?.email ?? "";

  // Who is signed in, with the name and the role in full; their options open below (AG-246).
  const account = (
    <Pressable
      onPress={() => {
        if (collapsed) setCollapsed(false);
        setAccountOpen(collapsed || !accountOpen);
      }}
      accessibilityRole="button"
      accessibilityState={{ expanded: accountOpen && !collapsed }}
      aria-expanded={accountOpen && !collapsed}
      accessibilityLabel={`Tu cuenta: ${accountName}, ${accountRole}`}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.account,
        isDrawer && styles.flex,
        collapsed && styles.accountCollapsed,
        (hovered || pressed) && { backgroundColor: theme.quietSurface },
      ]}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{accountName.slice(0, 1).toUpperCase()}</Text>
      </View>
      {collapsed ? null : (
        <>
          <View style={styles.flex}>
            <Text style={styles.storeName} numberOfLines={2}>
              {accountName}
            </Text>
            <Text style={styles.role}>{accountRole}</Text>
          </View>
          <Icon name={accountOpen ? "chevronUp" : "chevronDown"} size={16} color={theme.muted} />
        </>
      )}
    </Pressable>
  );
  const accountOptions: { icon: IconName; label: string; onPress: () => void }[] = [
    // It belongs to who works in a store; without one, the password is changed by email.
    seller
      ? { icon: "userCircle", label: "Mi cuenta", onPress: () => void go("/my-account") }
      : { icon: "lock", label: "Cambiar contraseña", onPress: () => void go("/forgot-password") },
    ...(seller
      ? [
          {
            icon: "bellRing" as const,
            label: "Preferencias de avisos",
            onPress: () => void go("/notification-preferences"),
          },
        ]
      : []),
    { icon: "logOut", label: "Cerrar sesión", onPress: () => void signOut() },
  ];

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
      <View onLayout={({ nativeEvent: { layout } }) => setHeaderEnd(layout.y + layout.height)}>
        <View style={[styles.top, isDrawer && styles.topDrawer]}>
          {isDrawer ? account : collapsed ? null : <BrandLockup />}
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
          {collapsed ? null : (
            <View style={styles.topActions}>
              {isDrawer ? null : <ThemeButton />}
              {zone === "admin" ? null : (
                <NotificationBell onPress={() => void go("/notifications")} />
              )}
            </View>
          )}
        </View>
        {isDrawer ? null : account}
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
                onPress={() => {
                  if (!seller && key === "store") return void go("/entrada");
                  // The phone's menu only shows the other list, to choose from it; beside the page,
                  // the page goes with the menu (AG-304).
                  if (isDrawer) return setPicked(key);
                  if (!selected) void go(key === "admin" ? "/admin/resumen" : "/(tabs)");
                }}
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
            onSubmitEditing={() => (found[0] ? openFound(found[0].href) : searchProducts())}
          />
        </View>
      )}
      {seller && zone === "store" && !collapsed ? (
        <Pressable
          onPress={() => setStoresOpen((open) => !open)}
          // With a single store it only says which one it is.
          disabled={!otherStores.length || loading}
          accessibilityRole={otherStores.length ? "button" : undefined}
          aria-expanded={otherStores.length ? storesOpen : undefined}
          accessibilityLabel={
            otherStores.length
              ? `Tienda ${seller.name}, cambiar de tienda${elsewhere ? `, ${elsewhere} avisos sin leer en tus otras tiendas` : ""}`
              : `Tu tienda: ${seller.name}`
          }
          style={({ hovered }: { hovered?: boolean }) => [
            styles.store,
            hovered && otherStores.length > 0 && { backgroundColor: theme.selectedSurface },
          ]}
        >
          <StoreAvatar name={seller.name} logo={seller.logo} size={34} />
          <View style={styles.flex}>
            <Text style={styles.storeName} numberOfLines={1}>
              {seller.name}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {loading
                ? "Cambiando de tienda…"
                : `${seller.handle ? `@${seller.handle}` : "AgeStyles"}${otherStores.length ? " · cambiar" : ""}`}
            </Text>
          </View>
          {elsewhere > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{elsewhere > 99 ? "99+" : String(elsewhere)}</Text>
            </View>
          ) : null}
          {otherStores.length > 0 ? (
            <Icon name={storesOpen ? "chevronUp" : "chevronDown"} size={16} color={theme.muted} />
          ) : null}
        </Pressable>
      ) : null}
      {seller && zone === "store" && !collapsed && storesOpen ? (
        <ScrollView
          style={styles.stores}
          contentContainerStyle={styles.storesList}
          accessibilityLabel="Tus otras tiendas"
          keyboardShouldPersistTaps="handled"
        >
          {otherStores.map((store) => (
            <Pressable
              key={store.id}
              accessibilityRole="button"
              onPress={() => {
                setStoresOpen(false);
                // A suspended one only has its orders to finish (AG-253).
                if (store.status === "suspended")
                  return void go(`/closing-orders?tienda=${encodeURIComponent(store.id)}`);
                onNavigate?.();
                void switchStore(store);
              }}
              style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
                styles.item,
                isDrawer && styles.itemTouch,
                (hovered || pressed) && { backgroundColor: theme.quietSurface },
              ]}
            >
              <StoreAvatar name={store.name} logo={store.logo} size={26} />
              <View style={styles.flex}>
                <Text style={[styles.itemText, { flex: 0 }]} numberOfLines={2}>
                  {store.name}
                </Text>
                {store.status === "suspended" ? <Text style={styles.role}>Suspendida</Text> : null}
              </View>
              {storeUnread[store.id] ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{storeUnread[store.id]}</Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {/* A new list for each part of the menu, so it always opens at the top. */}
      <ScrollView
        key={searching ? "search" : zone}
        style={styles.flex}
        contentContainerStyle={styles.groups}
        keyboardShouldPersistTaps="handled"
      >
        {searching ? (
          <View style={styles.group} accessibilityLabel="Resultados de la búsqueda">
            {[
              ...found.map((item) => ({ ...item, onPress: () => openFound(item.href) })),
              ...(hasPermission(member, "products")
                ? [
                    {
                      href: "search",
                      icon: "search" as const,
                      label: `Buscar «${query.trim()}» en Productos`,
                      onPress: searchProducts,
                    },
                  ]
                : []),
            ].map(({ href, icon, label, onPress }) => (
              <Pressable
                key={href}
                onPress={onPress}
                accessibilityRole="link"
                style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
                  styles.item,
                  isDrawer && styles.itemTouch,
                  (hovered || pressed) && { backgroundColor: theme.quietSurface },
                ]}
              >
                <Icon name={icon} size={18} color={theme.action} />
                <Text style={styles.itemText} numberOfLines={2}>
                  {label}
                </Text>
              </Pressable>
            ))}
            {!found.length ? (
              <Text style={[styles.muted, styles.nothing]}>Ninguna sección se llama así.</Text>
            ) : null}
          </View>
        ) : null}
        {(searching ? [] : groups).map((group, index) => {
          const fixed = index === 0 || collapsed;
          const expanded =
            fixed ||
            (opened === null
              ? group.title === here || (group.open && (!here || here === groups[0].title))
              : opened === group.title);
          return (
            <View key={group.title} style={fixed ? styles.group : null}>
              {fixed ? null : (
                <Pressable
                  onPress={() => setOpened(expanded ? "" : group.title)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  style={({ hovered }: { hovered?: boolean }) => [
                    styles.item,
                    isDrawer && styles.itemTouch,
                    hovered && { backgroundColor: theme.quietSurface },
                  ]}
                >
                  <Icon name={group.icon} size={18} color={theme.muted} />
                  <Text style={[styles.itemText, styles.groupText]} numberOfLines={2}>
                    {group.title}
                  </Text>
                  {!expanded && groupPending(group) > 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>
                        {groupPending(group) > 99 ? "99+" : String(groupPending(group))}
                      </Text>
                    </View>
                  ) : null}
                  <Icon
                    name={expanded ? "chevronUp" : "chevronDown"}
                    size={16}
                    color={theme.muted}
                  />
                </Pressable>
              )}
              {expanded
                ? group.items.map((item) => {
                    const active = item.match(pathname);
                    const badge =
                      item.href === "/notifications" ? unread : pendingCount(waiting, item.pending);
                    return (
                      <Pressable
                        key={item.href}
                        ref={active ? activeItem : undefined}
                        onPress={() => void go(item.href)}
                        accessibilityRole="link"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={
                          collapsed
                            ? badge > 0
                              ? `${item.label}, ${badge} ${item.pending ? "pendientes" : "sin leer"}`
                              : item.label
                            : undefined
                        }
                        style={({ hovered }: { hovered?: boolean }) => [
                          styles.item,
                          isDrawer && styles.itemTouch,
                          collapsed && styles.itemCollapsed,
                          !fixed && styles.itemInside,
                          active && styles.itemActive,
                          hovered && !active && { backgroundColor: theme.quietSurface },
                        ]}
                      >
                        <View>
                          <Icon
                            name={item.icon}
                            size={fixed ? 18 : 17}
                            color={active ? theme.action : theme.muted}
                          />
                          {collapsed && badge > 0 ? <View style={styles.badgeDot} /> : null}
                        </View>
                        {collapsed ? null : (
                          <>
                            <Text
                              style={[styles.itemText, active && styles.itemTextActive]}
                              numberOfLines={2}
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
                  })
                : null}
            </View>
          );
        })}
        {!collapsed && <AppVersion />}
      </ScrollView>
      <View style={[styles.bottom, collapsed && styles.bottomCollapsed]}>
        {(
          [
            { href: "/settings", icon: "settings", label: "Ajustes", name: "Ajustes de la app" },
            {
              href: "/tienda",
              icon: "shoppingBag",
              label: "Comprar",
              name: "Comprar en AgeStyles",
            },
          ] as const
        ).map(({ href, icon, label, name }) => (
          <Pressable
            key={href}
            onPress={() => void go(href)}
            accessibilityRole="link"
            accessibilityState={{ selected: pathname === href }}
            accessibilityLabel={name}
            style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
              styles.bottomButton,
              collapsed && styles.bottomButtonCollapsed,
              (hovered || pressed || pathname === href) && {
                backgroundColor: theme.selectedSurface,
              },
            ]}
          >
            <Icon name={icon} size={18} color={theme.muted} />
            {collapsed ? null : (
              <Text style={styles.bottomText} numberOfLines={1}>
                {label}
              </Text>
            )}
          </Pressable>
        ))}
        {isDrawer ? <ThemeButton /> : null}
      </View>
      {accountOpen && !collapsed ? (
        <>
          <Pressable
            onPress={() => setAccountOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Cerrar las opciones de tu cuenta"
            style={[
              styles.accountScrim,
              { top: headerEnd },
              !isDrawer && { backgroundColor: "transparent" },
            ]}
          />
          <View style={[styles.accountPanel, { top: headerEnd + 6 }]}>
            {accountEmail ? (
              <Text style={styles.accountEmail} selectable>
                {accountEmail}
              </Text>
            ) : null}
            {accountOptions.map(({ icon, label, onPress }) => (
              <Pressable
                key={label}
                onPress={() => {
                  setAccountOpen(false);
                  onPress();
                }}
                accessibilityRole="button"
                style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
                  styles.item,
                  isDrawer && styles.itemTouch,
                  (hovered || pressed) && { backgroundColor: theme.selectedSurface },
                ]}
              >
                <Icon name={icon} size={18} color={theme.muted} />
                <Text style={styles.itemText}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const NEXT_THEME = {
  system: { next: "light", icon: "monitor", label: "Tema del dispositivo (cambiar a claro)" },
  light: { next: "dark", icon: "sun", label: "Tema claro (cambiar a oscuro)" },
  dark: { next: "system", icon: "moon", label: "Tema oscuro (usar el del dispositivo)" },
} as const;

/** The theme at one tap, like in the Tienda; «Ajustes de la app» has the three together. */
function ThemeButton() {
  const theme = useBusinessTheme();
  const { preference, setPreference } = useThemePreference();
  const { next, icon, label } = NEXT_THEME[preference];
  return (
    <Pressable
      onPress={() => setPreference(next)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
        pressed && { opacity: 0.6 },
      ]}
    >
      <Icon name={icon} size={21} color={theme.text} />
    </Pressable>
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
      flexShrink: 1,
      minWidth: 0,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 4,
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
    topDrawer: { paddingHorizontal: 0, gap: 4 },
    topActions: { flexDirection: "row", alignItems: "center" },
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
    stores: {
      maxHeight: 264,
      flexGrow: 0,
      marginTop: -4,
      marginBottom: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    storesList: { padding: 4, gap: 2 },
    storeName: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 12, marginTop: 2 },
    flex: { flex: 1 },
    nothing: { paddingHorizontal: 10, paddingVertical: 8 },
    groupText: { flex: 1, fontWeight: "600" },
    itemInside: { paddingLeft: 24 },
    groups: { gap: 6, paddingVertical: 6 },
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
      paddingVertical: 3,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    itemTouch: { minHeight: 46 },
    itemActive: { backgroundColor: theme.selectedSurface },
    itemText: { flex: 1, color: theme.text, fontSize: 14 },
    itemTextActive: { color: theme.action, fontWeight: "600" },
    account: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 8,
      paddingVertical: 6,
      borderRadius: 10,
    },
    role: { color: theme.muted, fontSize: 12, lineHeight: 16 },
    accountScrim: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(0,0,0,0.35)",
    },
    accountPanel: {
      position: "absolute",
      left: 12,
      right: 12,
      padding: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
    },
    accountEmail: { color: theme.muted, fontSize: 12, paddingHorizontal: 10, paddingVertical: 8 },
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
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    bottomCollapsed: { flexDirection: "column" },
    bottomButton: {
      flex: 1,
      minHeight: 44,
      paddingHorizontal: 8,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderRadius: 10,
      backgroundColor: theme.quietSurface,
    },
    bottomButtonCollapsed: { flex: 0, flexBasis: "auto", width: 44, paddingHorizontal: 0 },
    bottomText: { flexShrink: 1, color: theme.text, fontSize: 14, fontWeight: "600" },
  });
