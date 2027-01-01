import { motion } from "@agestyles/design-tokens";
import { useShoppingHelp } from "./shopping-help";
import { AppVersion } from "@agestyles/app-updates";
import { Icon, type IconName } from "@agestyles/icons";
import { SearchField, useReducedMotion } from "@agestyles/ui-native";
import {
  DrawerContentComponentProps,
  DrawerContentScrollView,
  useDrawerStatus,
} from "@react-navigation/drawer";
import { useGlobalSearchParams, useSegments, usePathname, useRouter, type Href } from "expo-router";
import React, { useMemo, useState, useEffect, useRef } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Animated,
  BackHandler,
  Platform,
  Keyboard,
  Linking,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useHasCountryChoice } from "../context/region-context";
import { useThemePreference, type ThemePreference } from "../context/theme-preference";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useTopCategories } from "../hooks/use-top-categories";
import { useCurrency } from "../hooks/use-currency";
import { CurrencySwitch } from "./currency-switch";
import { RegionSelector } from "./region-selector";
import { buyerExit, buyerHref, buyerPath, buyerPathname, publicStoreUrl } from "../config";

const HOME = "/(drawer)/(tabs)/(home)";

function useExpansion(open: boolean, onEnd?: (open: boolean) => void, native = false) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: reduced ? 0 : open ? motion.standard : motion.brief,
      easing: open ? Easing.bezier(...motion.easeOut) : Easing.bezier(...motion.easeIn),
      useNativeDriver: native && Platform.OS !== "web",
    });
    animation.start(({ finished }) => {
      if (finished) onEnd?.(open);
    });
    return () => animation.stop();
  }, [open, progress, reduced, onEnd, native]);
  return progress;
}

function CategoryArrow({ open, color }: { open: boolean; color: string }) {
  const progress = useExpansion(open);
  const rotate = progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Icon name="chevronDown" size={18} color={color} />
    </Animated.View>
  );
}

function CategoryList({ open, children }: React.PropsWithChildren<{ open: boolean }>) {
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(0);
  // Keep the content during collapse, then remove its links from keyboard navigation.
  const [mounted, setMounted] = useState(open);
  const progress = useExpansion(open, setMounted);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  const animatedHeight = useMemo(() => Animated.multiply(progress, height), [height, progress]);
  // Reduced motion uses the natural layout immediately, without height or opacity transitions.
  if (reduced) return open ? <View>{children}</View> : null;
  if (!open && !mounted) return null;
  return (
    <Animated.View
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      style={{ overflow: "hidden", height: animatedHeight, opacity: progress }}
    >
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0 }}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      >
        {children}
      </View>
    </Animated.View>
  );
}

/** Keep the main menu mounted while browsing categories so its scroll position survives. */
export function DrawerContent(props: DrawerContentComponentProps) {
  const help = useShoppingHelp();
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  // The list ends above Android's buttons instead of passing under them (AG-161).
  const insets = useSafeAreaInsets();
  const bottom = Platform.OS === "web" ? 0 : insets.bottom;
  const exit = buyerExit();
  const { customer } = useCustomer();
  const { preference, setPreference } = useThemePreference();
  const { available: hasCurrency } = useCurrency();
  const hasCountryChoice = useHasCountryChoice();
  const topCategories = useTopCategories();
  // Búsqueda del drawer (móvil): la home lee q con useLocalSearchParams
  // y busca en el servidor, igual que la búsqueda del sidebar web.
  const [query, setQuery] = useState("");
  // Multiple groups can stay expanded in the categories panel.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const drawerOpen = useDrawerStatus() === "open";
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const selectedRef = useRef<View>(null);
  const path = buyerPathname(usePathname());
  const params = useGlobalSearchParams<{ filtro?: string; ids?: string }>();
  const categoryId =
    path === "/" && params.filtro === "categoria" ? params.ids?.split(",")[0] : undefined;
  const [panelVisible, setPanelVisible] = useState(false);
  const [panelWidth, setPanelWidth] = useState(0);
  const panelScroll = useRef<ScrollView>(null);
  const panelContent = useRef<View>(null);
  const opener = useRef<View>(null);
  const back = useRef<View>(null);
  const previousOpen = useRef(false);
  const onPanelEnd = React.useCallback(
    (visible: boolean) => {
      setPanelVisible(visible);
      if (drawerOpen && Platform.OS === "web" && visible !== previousOpen.current) {
        if (visible) back.current?.focus();
        else opener.current?.focus();
      }
      previousOpen.current = visible;
    },
    [drawerOpen],
  );
  const progress = useExpansion(categoriesOpen, onPanelEnd, true);
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [panelWidth, 0] });
  useEffect(() => {
    if (!drawerOpen || !categoriesOpen) return;
    const close = () => {
      setCategoriesOpen(false);
      return true;
    };
    if (Platform.OS === "web") {
      const escape = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      };
      document.addEventListener("keydown", escape, true);
      return () => document.removeEventListener("keydown", escape, true);
    }
    const sub = BackHandler.addEventListener("hardwareBackPress", close);
    return () => sub.remove();
  }, [drawerOpen, categoriesOpen]);
  const scrolled = useRef<string | null>(null);
  const menuHeight = useRef(0);
  const isCart = (useSegments() as readonly string[]).includes("(cart)");
  const active = isCart
    ? "Carrito"
    : path.startsWith("/account/orders")
      ? "Mis pedidos"
      : path === "/account/login"
        ? "Iniciar sesión"
        : path.startsWith("/account")
          ? "Mi cuenta"
          : path === "/favorites"
            ? "Favoritos"
            : path === "/stores" || params.filtro === "tienda"
              ? "Tiendas"
              : params.filtro === "novedades"
                ? "Novedades"
                : path === "/" && !params.filtro
                  ? "Inicio"
                  : !categoryId && (path === "/" || path.startsWith("/product/"))
                    ? "Todos los productos"
                    : null;
  useEffect(() => {
    if (!drawerOpen) {
      setCategoriesOpen(false);
      return;
    }
    if (!categoryId || !topCategories.length) return;
    setCategoriesOpen(true);
    const parent = topCategories.find((c) => c.children.some((child) => child.id === categoryId));
    if (parent) setExpanded((previous) => new Set(previous).add(parent.id));
  }, [drawerOpen, categoryId, topCategories]);
  useEffect(() => {
    if (!drawerOpen) {
      scrolled.current = null;
      return;
    }
    if (categoryId && (!categoriesOpen || !panelVisible)) return;
    const key = categoryId ?? active;
    if (!key || scrolled.current === key) return;
    const frame = requestAnimationFrame(() => {
      const target = categoryId ? panelContent : content;
      const list = categoryId ? panelScroll : scroll;
      if (!target.current || !selectedRef.current) return;
      selectedRef.current.measureLayout(target.current, (_, y) => {
        scrolled.current = key;
        // The menu opens from the top unless the current entry would be out of sight (AG-161).
        const visible = !categoryId && y + 60 < menuHeight.current;
        list.current?.scrollTo({ y: visible ? 0 : Math.max(0, y - 76), animated: false });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [drawerOpen, active, categoryId, topCategories, categoriesOpen, panelVisible, expanded]);
  const toggleCategory = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  function go(href: Href) {
    props.navigation.closeDrawer();
    router.push(href);
  }

  /** The legal pages are plain files of the Tienda website, outside the app. */
  const openLegal = (page: string) => {
    props.navigation.closeDrawer();
    void Linking.openURL(publicStoreUrl(page)).catch(() => undefined);
  };

  const submitSearch = () => {
    go(buyerHref({ pathname: HOME, params: { q: query.trim() } }));
  };

  const item = (label: string, onPress: () => void, icon: IconName, tile = false) => {
    const selected = active === label;
    const color = selected ? (tile ? colors.onTint : colors.tint) : colors.text;
    return (
      <Pressable
        key={label}
        ref={selected ? selectedRef : undefined}
        accessibilityState={{ selected }}
        onPress={onPress}
        accessibilityRole="link"
        style={({ pressed }) => [
          tile ? styles.tile : styles.item,
          selected && (tile ? styles.tileActive : styles.active),
          pressed && styles.pressed,
        ]}
      >
        <Icon name={icon} size={tile ? 21 : 18} color={selected || tile ? color : colors.icon} />
        <Text
          style={[tile ? styles.tileText : styles.itemText, { color }, selected && styles.bold]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const themes: { value: ThemePreference; label: string; icon: IconName }[] = [
    { value: "system", label: "Tema del sistema", icon: "monitor" },
    { value: "light", label: "Tema claro", icon: "sun" },
    { value: "dark", label: "Tema oscuro", icon: "moon" },
  ];

  return (
    <View
      style={styles.root}
      onLayout={(e) => setPanelWidth(e.nativeEvent.layout.width)}
      // Closed, it is only out of sight: the keyboard must not go through it.
      {...(Platform.OS === "web" && !drawerOpen ? { inert: true } : {})}
    >
      <View
        // The room for the clock is outside the list, so nothing scrolls under it.
        style={{ flex: 1, paddingTop: insets.top, paddingBottom: bottom }}
        pointerEvents={categoriesOpen ? "none" : "auto"}
        accessibilityElementsHidden={categoriesOpen}
        importantForAccessibility={categoriesOpen ? "no-hide-descendants" : "auto"}
        {...(Platform.OS === "web" && categoriesOpen ? { inert: true } : {})}
      >
        <DrawerContentScrollView
          {...props}
          ref={scroll}
          onLayout={(e) => {
            menuHeight.current = e.nativeEvent.layout.height;
          }}
          contentContainerStyle={[styles.fill, styles.listEnd, { paddingTop: 12 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View ref={content} collapsable={false} style={styles.fill}>
            <View style={[styles.preferences, { marginBottom: 12 }]}>
              <Text style={styles.title} accessibilityRole="header">
                Menú
              </Text>
              <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Tema">
                {themes.map((theme) => {
                  const selected = preference === theme.value;
                  return (
                    <Pressable
                      key={theme.value}
                      onPress={() => setPreference(theme.value)}
                      accessibilityRole="radio"
                      accessibilityLabel={theme.label}
                      aria-checked={selected}
                      accessibilityState={{ selected, checked: selected }}
                      style={({ pressed }) => [
                        styles.segmentItem,
                        selected && styles.segmentItemSelected,
                        pressed && !selected && styles.segmentPressed,
                      ]}
                    >
                      <Icon
                        name={theme.icon}
                        size={20}
                        color={selected ? colors.onTint : colors.icon}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={styles.searchWrap}>
              <SearchField
                value={query}
                onChangeText={setQuery}
                placeholder="Buscar productos"
                accessibilityLabel="Buscar productos"
                returnKeyType="search"
                onSubmitEditing={submitSearch}
              />
            </View>

            {exit ? (
              // Inside Negocio (AG-31): back to the managed store, keeping both sessions.
              <View style={styles.section}>
                {item(
                  exit.label,
                  () => {
                    props.navigation.closeDrawer();
                    router.replace(exit.href);
                  },
                  "store",
                )}
              </View>
            ) : null}

            <View style={styles.grid} accessibilityLabel="Páginas del sitio">
              {item("Inicio", () => go(buyerHref(HOME)), "home", true)}
              {item(
                "Todos los productos",
                () => go({ pathname: buyerPath(HOME), params: { filtro: "todos" } }),
                "list",
                true,
              )}
              {item(
                "Novedades",
                () => go({ pathname: buyerPath(HOME), params: { filtro: "novedades" } }),
                "bell",
                true,
              )}
              {item("Tiendas", () => go(buyerHref("/stores")), "store", true)}
            </View>

            {topCategories.length > 0 && (
              <Pressable
                ref={opener}
                accessibilityRole="button"
                accessibilityState={{ expanded: categoriesOpen }}
                onPress={() => {
                  Keyboard.dismiss();
                  setCategoriesOpen(true);
                }}
                style={({ pressed }) => [styles.item, styles.categories, pressed && styles.pressed]}
              >
                <Icon name="boxes" size={19} color={colors.text} />
                <Text style={[styles.itemText, styles.bold, { flex: 1 }]}>Categorías</Text>
                <Icon name="chevronRight" size={18} color={colors.icon} />
              </Pressable>
            )}

            <View style={styles.section} accessibilityLabel="Tu cuenta">
              <Text style={styles.heading}>Tu cuenta</Text>
              {item(
                "Ayuda de compra",
                () => {
                  props.navigation.closeDrawer();
                  help();
                },
                "help",
              )}
              {item("Carrito", () => go(buyerHref("/carrito")), "shoppingCart")}
              {item("Favoritos", () => go(buyerHref("/(drawer)/(tabs)/favorites")), "heart")}
              {item(
                "Mis pedidos",
                () => go(buyerHref("/(drawer)/(tabs)/account/orders")),
                "package",
              )}
              {customer
                ? item("Mi cuenta", () => go(buyerHref("/(drawer)/(tabs)/account")), "user")
                : item(
                    "Iniciar sesión",
                    () => go(buyerHref("/(drawer)/(tabs)/account/login")),
                    "user",
                  )}
            </View>

            <View style={styles.section} accessibilityLabel="AgeStyles">
              <Text style={styles.heading}>AgeStyles</Text>
              {item(
                "Contactar con AgeStyles",
                () => {
                  props.navigation.closeDrawer();
                  help("", "contact");
                },
                "send",
              )}
              {item("Términos", () => openLegal("/terminos"), "info")}
              {item("Privacidad", () => openLegal("/privacidad"), "shieldCheck")}
            </View>

            <View style={styles.footer}>
              {" "}
              {hasCountryChoice ? (
                <View style={styles.section}>
                  <RegionSelector onRegionChange={() => props.navigation.closeDrawer()} />
                </View>
              ) : null}
              {hasCurrency && (
                <View style={[styles.section, styles.preferences]}>
                  <Text style={styles.heading}>Moneda</Text>
                  <CurrencySwitch />
                </View>
              )}
              <AppVersion />
            </View>
          </View>
        </DrawerContentScrollView>
      </View>
      {(categoriesOpen || panelVisible) && (
        <Animated.View
          style={[styles.panel, { paddingBottom: bottom, transform: [{ translateX }] }]}
          accessibilityViewIsModal
        >
          <DrawerContentScrollView
            {...props}
            ref={panelScroll}
            contentContainerStyle={styles.listEnd}
          >
            <View ref={panelContent} collapsable={false} style={styles.container}>
              <Pressable
                accessibilityRole="button"
                ref={back}
                onPress={() => setCategoriesOpen(false)}
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}
              >
                <Icon name="arrowLeft" size={20} color={colors.tint} />
                <Text style={styles.activeText}>Volver al menú</Text>
              </Pressable>
              <Text accessibilityRole="header" style={[styles.title, { marginVertical: 14 }]}>
                Categorías
              </Text>
              {topCategories.map((category) => {
                const hasChildren = category.children.length > 0;
                const isOpen = expanded.has(category.id);
                const filterBy = (target: { name: string; ids: string[] }) =>
                  go({
                    pathname: buyerPath(HOME),
                    params: { filtro: "categoria", nombre: target.name, ids: target.ids.join(",") },
                  });
                return (
                  <View key={category.id}>
                    <View style={styles.categoryRow}>
                      <Pressable
                        ref={categoryId === category.id ? selectedRef : undefined}
                        accessibilityState={{ selected: categoryId === category.id }}
                        onPress={() => filterBy(category)}
                        accessibilityRole="link"
                        accessibilityLabel={`${category.name}, ver todo`}
                        style={({ pressed }) => [
                          categoryId === category.id && styles.active,
                          styles.categoryName,
                          pressed && { backgroundColor: colors.surfaceMuted },
                        ]}
                      >
                        <Text
                          style={[styles.itemText, categoryId === category.id && styles.activeText]}
                        >
                          {category.name}
                        </Text>
                      </Pressable>
                      {hasChildren ? (
                        // Opens the group inside the menu: the menu stays open to pick a subcategory.
                        <Pressable
                          onPress={() => toggleCategory(category.id)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isOpen }}
                          accessibilityLabel={`${category.name}: ${isOpen ? "plegar" : "desplegar"} subcategorías`}
                          hitSlop={4}
                          style={({ pressed }) => [
                            styles.chevron,
                            pressed && { backgroundColor: colors.surfaceMuted },
                          ]}
                        >
                          <CategoryArrow open={isOpen} color={colors.icon} />
                        </Pressable>
                      ) : null}
                    </View>
                    {hasChildren ? (
                      <CategoryList open={isOpen}>
                        <View style={styles.children}>
                          {category.children.map((child) => (
                            <Pressable
                              key={child.id}
                              ref={categoryId === child.id ? selectedRef : undefined}
                              accessibilityState={{ selected: categoryId === child.id }}
                              onPress={() => filterBy(child)}
                              accessibilityRole="link"
                              style={({ pressed }) => [
                                categoryId === child.id && styles.active,
                                styles.item,
                                pressed && { backgroundColor: colors.surfaceMuted },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.childText,
                                  categoryId === child.id && styles.activeText,
                                ]}
                              >
                                {child.name}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      </CategoryList>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </DrawerContentScrollView>
        </Animated.View>
      )}
    </View>
  );
}

const createStyles = (colors: (typeof Colors)[keyof typeof Colors]) =>
  StyleSheet.create({
    root: { flex: 1, overflow: "hidden", backgroundColor: colors.cardBackground },
    panel: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.cardBackground },
    grid: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "space-between",
      rowGap: 8,
      marginVertical: 12,
    },
    tile: {
      width: "48.5%",
      padding: 10,
      minHeight: 76,
      justifyContent: "center",
      gap: 8,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tileActive: { backgroundColor: colors.tint, borderColor: colors.tint },
    tileText: { fontSize: 14, lineHeight: 18 },
    bold: { fontWeight: "700" },
    pressed: { opacity: 0.68 },
    categories: { backgroundColor: colors.surfaceMuted, marginBottom: 12, paddingHorizontal: 12 },
    active: {
      backgroundColor: colors.surfaceMuted,
      borderLeftWidth: 3,
      borderLeftColor: colors.tint,
    },
    activeText: { color: colors.tint, fontWeight: "700" },
    fill: { flexGrow: 1 },
    listEnd: { paddingBottom: 12 },
    footer: { marginTop: "auto" },
    container: { paddingBottom: 12 },
    title: {
      color: colors.text,
      fontSize: 22,
      fontWeight: "700",
    },
    searchWrap: { marginBottom: 2 },
    section: {
      paddingVertical: 8,
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    heading: {
      color: colors.icon,
      fontSize: 14,
      fontWeight: "700",
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    item: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 8,
      borderRadius: 10,
    },
    itemText: { flexShrink: 1, color: colors.text, fontSize: 15 },
    categoryRow: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      flexDirection: "row",
      alignItems: "center",
    },
    categoryName: {
      flex: 1,
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 8,
      borderRadius: 10,
    },
    chevron: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
    },
    children: {
      marginLeft: 16,
      paddingLeft: 8,
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: colors.border,
    },
    childText: { color: colors.text, fontSize: 14 },
    preferences: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
      flexWrap: "wrap",
    },
    segment: {
      flexDirection: "row",
      alignSelf: "flex-start",
      padding: 2,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    segmentItem: {
      width: 44,
      height: 44,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    segmentItemSelected: { backgroundColor: colors.tint },
    segmentPressed: { backgroundColor: colors.surfaceMuted },
  });
