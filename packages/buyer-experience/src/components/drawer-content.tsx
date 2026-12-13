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
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useHasCountryChoice } from "../context/region-context";
import { useThemePreference, type ThemePreference } from "../context/theme-preference";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useTopCategories } from "../hooks/use-top-categories";
import { CurrencySwitch } from "./currency-switch";
import { RegionSelector } from "./region-selector";
import { buyerExit, buyerHref, buyerPath, buyerPathname } from "../config";

const HOME = "/(drawer)/(tabs)/(home)";

function useExpansion(open: boolean, onEnd?: (open: boolean) => void) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: reduced ? 0 : open ? 250 : 190,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) onEnd?.(open);
    });
    return () => animation.stop();
  }, [open, progress, reduced, onEnd]);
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

function CategoryList({
  open,
  children,
  onOpened,
}: React.PropsWithChildren<{ open: boolean; onOpened?: () => void }>) {
  const [height, setHeight] = useState(0);
  // Keep the content during collapse, then remove its links from keyboard navigation.
  const [mounted, setMounted] = useState(open);
  const onEnd = React.useCallback(
    (visible: boolean) => {
      setMounted(visible);
      if (visible) onOpened?.();
    },
    [onOpened],
  );
  const progress = useExpansion(open, onEnd);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  const animatedHeight = useMemo(() => Animated.multiply(progress, height), [height, progress]);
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

/** Same menu as the legacy catalog: pages, categories, appearance and account. */
export function DrawerContent(props: DrawerContentComponentProps) {
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const exit = buyerExit();
  const { customer } = useCustomer();
  const { preference, setPreference } = useThemePreference();
  const hasCountryChoice = useHasCountryChoice();
  const topCategories = useTopCategories();
  // Búsqueda del drawer (móvil): la home lee q con useLocalSearchParams
  // y busca en el servidor, igual que la búsqueda del sidebar web.
  const [query, setQuery] = useState("");
  // Main categories open in place (several at once) without closing the menu.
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
  const [categoriesReady, setCategoriesReady] = useState(false);
  const onCategoriesOpened = React.useCallback(() => setCategoriesReady(true), []);
  const scrolled = useRef<string | null>(null);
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
    if (!drawerOpen || !categoryId) return;
    setCategoriesOpen(true);
    const parent = topCategories.find((c) => c.children.some((child) => child.id === categoryId));
    if (parent) setExpanded((previous) => new Set(previous).add(parent.id));
  }, [drawerOpen, categoryId, topCategories]);
  useEffect(() => {
    if (!drawerOpen) {
      scrolled.current = null;
      return;
    }
    if (categoryId && !categoriesReady) return;
    const key = categoryId ?? active;
    if (!key || scrolled.current === key) return;
    const frame = requestAnimationFrame(() => {
      if (!content.current || !selectedRef.current) return;
      selectedRef.current.measureLayout(content.current, (_, y) => {
        scrolled.current = key;
        scroll.current?.scrollTo({ y: Math.max(0, y - 76), animated: false });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [drawerOpen, active, categoryId, topCategories, categoriesOpen, categoriesReady, expanded]);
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

  const submitSearch = () => {
    go(buyerHref({ pathname: HOME, params: { q: query.trim() } }));
  };

  const item = (label: string, onPress: () => void, icon?: Parameters<typeof Icon>[0]["name"]) => (
    <Pressable
      key={label}
      ref={active === label ? selectedRef : undefined}
      accessibilityState={{ selected: active === label }}
      onPress={onPress}
      accessibilityRole="link"
      style={({ pressed }) => [
        styles.item,
        active === label && styles.active,
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={18} color={active === label ? colors.tint : colors.icon} />
      ) : null}
      <Text style={[styles.itemText, active === label && styles.activeText]}>{label}</Text>
    </Pressable>
  );

  const themes: { value: ThemePreference; label: string; icon: IconName }[] = [
    { value: "system", label: "Tema del sistema", icon: "monitor" },
    { value: "light", label: "Tema claro", icon: "sun" },
    { value: "dark", label: "Tema oscuro", icon: "moon" },
  ];

  return (
    <DrawerContentScrollView {...props} ref={scroll}>
      <View ref={content} collapsable={false} style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Menú principal
        </Text>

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

        <View style={styles.section} accessibilityLabel="Páginas del sitio">
          {item("Inicio", () => go(buyerHref(HOME)), "home")}
          {item(
            "Todos los productos",
            () => go({ pathname: buyerPath(HOME), params: { filtro: "todos" } }),
            "list",
          )}
          {item(
            "Novedades",
            () => go({ pathname: buyerPath(HOME), params: { filtro: "novedades" } }),
            "bell",
          )}
          {item("Tiendas", () => go(buyerHref("/stores")), "store")}
        </View>

        {topCategories.length ? (
          <View style={styles.section} accessibilityLabel="Categorías de productos">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: categoriesOpen }}
              onPress={() => {
                setCategoriesReady(false);
                setCategoriesOpen((v) => !v);
              }}
              style={styles.categoryRow}
            >
              <Text style={[styles.heading, { flex: 1 }, categoryId && styles.activeText]}>
                Categorías
              </Text>
              <View style={styles.chevron}>
                <CategoryArrow open={categoriesOpen} color={colors.icon} />
              </View>
            </Pressable>
            <CategoryList open={categoriesOpen} onOpened={onCategoriesOpened}>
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
            </CategoryList>
          </View>
        ) : null}

        <View style={styles.section} accessibilityLabel="Tu cuenta">
          <Text style={styles.heading}>Tu cuenta</Text>
          {item("Carrito", () => go(buyerHref("/(drawer)/(tabs)/(cart)")), "shoppingCart")}
          {item("Favoritos", () => go(buyerHref("/(drawer)/(tabs)/favorites")), "heart")}
          {item("Mis pedidos", () => go(buyerHref("/(drawer)/(tabs)/account/orders")), "package")}
          {customer
            ? item("Mi cuenta", () => go(buyerHref("/(drawer)/(tabs)/account")), "user")
            : item("Iniciar sesión", () => go(buyerHref("/(drawer)/(tabs)/account/login")), "user")}
        </View>

        <View style={[styles.section, styles.preferences]}>
          <CurrencySwitch />
          <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Tema">
            {themes.map((theme) => {
              const selected = preference === theme.value;
              return (
                <Pressable
                  key={theme.value}
                  onPress={() => setPreference(theme.value)}
                  accessibilityRole="radio"
                  accessibilityLabel={theme.label}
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

        {hasCountryChoice ? (
          <View style={styles.section}>
            <RegionSelector onRegionChange={() => props.navigation.closeDrawer()} />
          </View>
        ) : null}
        <AppVersion />
      </View>
    </DrawerContentScrollView>
  );
}

const createStyles = (colors: (typeof Colors)[keyof typeof Colors]) =>
  StyleSheet.create({
    active: {
      backgroundColor: colors.surfaceMuted,
      borderLeftWidth: 3,
      borderLeftColor: colors.tint,
    },
    activeText: { color: colors.tint, fontWeight: "700" },
    container: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: 24 },
    title: {
      color: colors.text,
      fontSize: 22,
      fontWeight: "700",
      paddingHorizontal: 8,
      marginBottom: 8,
    },
    searchWrap: { marginHorizontal: 8, marginBottom: 4 },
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
    categoryRow: { flexDirection: "row", alignItems: "center" },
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
