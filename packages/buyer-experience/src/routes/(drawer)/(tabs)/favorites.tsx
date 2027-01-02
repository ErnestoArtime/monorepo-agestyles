import { FollowedStores } from "../../../components/followed-stores";
import { ProductCard } from "../../../components/product-card";
import { WebFooter } from "../../../components/web-footer";
import { ProductDetail } from "../../../components/product-detail";
import { CONTENT_MAX, useResponsive } from "../../../hooks/use-responsive";
import { Colors } from "../../../constants/theme";
import { useFavorites } from "../../../context/favorites-context";
import { useRegion } from "../../../context/region-context";
import { useColorScheme } from "../../../hooks/use-color-scheme";
import { buyerPath } from "../../../config";
import { Icon } from "@agestyles/icons";
import { useFollows } from "../../../context/follows-context";
import { useRouter } from "expo-router";
import { favoriteCards } from "../../../lib/favorite-cards";
import { cardAsProduct, fetchCatalog } from "../../../lib/storefront";
import type { HttpTypes } from "@medusajs/types";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

type FavoritesTab = "productos" | "tiendas";

/** Favoritos: the saved products and, in the second tab, the stores the customer follows (AG-70). */
export default function FavoritesScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [tab, setTab] = useState<FavoritesTab>("productos");
  const { favoriteIds, ready } = useFavorites();
  const { follows, phase, signedIn } = useFollows();
  const { isWideWeb } = useResponsive();
  const tabs = [
    {
      value: "productos",
      label: "Productos",
      icon: "heart",
      count: ready ? favoriteIds.length : null,
    },
    {
      value: "tiendas",
      label: "Tiendas",
      icon: "store",
      count: signedIn && phase === "ready" ? follows.length : null,
    },
  ] as const;
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.heading, styles.wide]}>
        {isWideWeb ? (
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Tus favoritos
          </Text>
        ) : null}
        <View style={[styles.tabs, { backgroundColor: colors.surfaceMuted }]}>
          {tabs.map((item) => {
            const selected = item.value === tab;
            const ink = selected ? colors.onTint : colors.text;
            return (
              <TouchableOpacity
                key={item.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                aria-pressed={selected}
                accessibilityLabel={
                  item.count === null ? item.label : `${item.label}, ${item.count}`
                }
                onPress={() => setTab(item.value)}
                style={[styles.tab, selected && { backgroundColor: colors.tint }]}
              >
                <Icon name={item.icon} color={ink} size={16} />
                <Text style={[styles.tabLabel, { color: ink }]}>{item.label}</Text>
                {item.count !== null ? (
                  <Text style={[styles.count, { color: ink }]}>{item.count}</Text>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      {tab === "productos" ? <FavoriteProducts /> : <FollowedStores />}
    </View>
  );
}

function FavoriteProducts() {
  const router = useRouter();
  const { columns, isWideWeb } = useResponsive();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { favoriteIds, ready, ownerScope, error: storageError, retryOwner } = useFavorites();
  const { selectedRegion, loading: regionLoading, error: regionError, reloadRegions } = useRegion();
  // A price/availability snapshot is meaningful only for the exact owner and selected region.
  // Equal region values (e.g. a background refresh returning a new object) keep the same snapshot.
  const regionId = selectedRegion?.id;
  const currency = selectedRegion?.currency_code;
  const scopeKey = useMemo(
    () => (ready && regionId ? JSON.stringify([ownerScope, regionId, currency ?? null]) : null),
    [ready, ownerScope, regionId, currency],
  );
  // Which favourites were asked for: taking one out only hides its card, nothing is read again.
  const [loaded, setLoaded] = useState<{
    scope: string;
    asked: ReadonlySet<string>;
    products: HttpTypes.StoreProduct[];
  } | null>(null);
  const current = loaded !== null && loaded.scope === scopeKey ? loaded : null;
  const complete = current !== null && favoriteIds.every((id) => current.asked.has(id));
  const [loadingScope, setLoadingScope] = useState<string | null>(null);
  const [errorScope, setErrorScope] = useState<string | null>(null);
  const error = scopeKey !== null && errorScope === scopeKey;
  // A modal belongs to this visit of the logical scope, not an earlier visit of the same key.
  const sheetScope = useMemo(() => ({ key: scopeKey }), [scopeKey]);
  const [sheet, setSheet] = useState<{
    productId: string;
    scope: typeof sheetScope;
    instance: number;
    open: boolean;
  } | null>(null);
  const sheetSequence = useRef(0);
  const requestId = useRef(0);
  const loaderScope = useMemo(
    () => ({ favoriteIds, ready, selectedRegion, scopeKey }),
    [favoriteIds, ready, selectedRegion, scopeKey],
  );
  const activeScope = useRef<typeof loaderScope | null>(null);

  const loadFavorites = useCallback(async (): Promise<void> => {
    // A retained retry handler from an old render must not replace the active request.
    if (activeScope.current !== loaderScope) return;
    const { favoriteIds, ready, selectedRegion, scopeKey } = loaderScope;
    const currentRequestId = ++requestId.current;
    const isCurrent = () =>
      activeScope.current === loaderScope && currentRequestId === requestId.current;
    if (!ready || !selectedRegion || scopeKey === null || favoriteIds.length === 0) {
      setLoadingScope(null);
      setErrorScope(null);
      return;
    }

    setLoadingScope(scopeKey);
    setErrorScope(null);
    try {
      const cards = await favoriteCards(favoriteIds, (productIds, limit) =>
        fetchCatalog({ regionId: selectedRegion.id, productIds, soldOut: true, limit }),
      );
      if (!isCurrent()) return;
      setLoaded({
        scope: scopeKey,
        asked: new Set(favoriteIds),
        products: cards.map((card) => cardAsProduct(card)),
      });
    } catch {
      if (!isCurrent()) return;
      setErrorScope(scopeKey);
    } finally {
      if (isCurrent()) setLoadingScope(null);
    }
  }, [loaderScope]);

  // Invalidate before the next passive reload or unmount can permit a late page to continue.
  useLayoutEffect(() => {
    activeScope.current = loaderScope;
    return () => {
      activeScope.current = null;
      requestId.current += 1;
    };
  }, [loaderScope]);

  const completeRef = useRef(complete);
  completeRef.current = complete;
  useEffect(() => {
    if (completeRef.current) {
      setLoadingScope(null);
      setErrorScope(null);
    } else void loadFavorites();
  }, [loadFavorites]);

  // Never relabel confirmed data from another region or owner using the new selection.
  const visibleProducts = useMemo(() => {
    const saved = new Set(favoriteIds);
    return current?.products.filter(({ id }) => saved.has(id)) ?? [];
  }, [current, favoriteIds]);
  const activeSheet = scopeKey !== null && sheet?.scope === sheetScope ? sheet : null;
  const awaitingSnapshot = scopeKey !== null && favoriteIds.length > 0 && !complete && !error;
  const needsRegion = ready && favoriteIds.length > 0 && !selectedRegion;
  const regionUnavailable = needsRegion && !regionLoading;
  const waiting =
    !storageError &&
    !regionUnavailable &&
    (!ready ||
      (needsRegion && regionLoading) ||
      (scopeKey !== null && loadingScope === scopeKey) ||
      awaitingSnapshot);
  const message = waiting
    ? "Cargando tus favoritos…"
    : error
      ? "No se pudieron cargar tus favoritos. Vuelve a intentarlo."
      : favoriteIds.length === 0
        ? "Toca el corazón de un producto para encontrarlo aquí."
        : "Tus favoritos no están disponibles en esta región por ahora.";

  const retry = (label: string, onPress: () => void) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        if (activeScope.current === loaderScope) onPress();
      }}
      style={[styles.retryButton, { backgroundColor: colors.tint }]}
    >
      <Text style={[styles.retryText, { color: colors.onTint }]}>Reintentar</Text>
    </TouchableOpacity>
  );
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={visibleProducts}
        key={`favorites-${columns}`}
        keyExtractor={(product) => product.id}
        numColumns={columns}
        // The list fails, and the page stays blank, with this style and a single column (AG-202).
        columnWrapperStyle={columns > 1 ? [styles.row, isWideWeb && styles.wideRow] : undefined}
        contentContainerStyle={[
          visibleProducts.length ? styles.list : styles.emptyList,
          isWideWeb && styles.listWide,
        ]}
        ListHeaderComponent={
          visibleProducts.length > 0 && error ? (
            <View style={[styles.retryPanel, isWideWeb && styles.wide]}>
              <Text style={[styles.emptyText, { color: colors.text }]}>
                No se pudieron actualizar tus favoritos. Se muestran los últimos datos.
              </Text>
              {retry("Volver a cargar favoritos", () => void loadFavorites())}
            </View>
          ) : null
        }
        ListFooterComponent={isWideWeb ? <WebFooter /> : null}
        ListFooterComponentStyle={isWideWeb && styles.footer}
        ListEmptyComponent={
          <View style={[styles.emptyState, isWideWeb && styles.wide]}>
            {waiting && (
              <>
                <ActivityIndicator color={colors.tint} />
                <Text style={[styles.emptyText, { color: colors.icon }]}>
                  Cargando tus favoritos…
                </Text>
              </>
            )}
            {storageError || error || regionUnavailable ? (
              <>
                <Text style={[styles.emptyText, { color: colors.text }]}>
                  {storageError ??
                    (regionUnavailable
                      ? (regionError ?? "No se pudieron cargar las regiones.")
                      : "No se pudieron cargar tus favoritos.")}
                </Text>
                {storageError
                  ? retry("Volver a cargar favoritos", retryOwner)
                  : regionUnavailable
                    ? retry("Volver a cargar regiones", () => void reloadRegions())
                    : retry("Volver a cargar favoritos", () => void loadFavorites())}
              </>
            ) : null}
            {!storageError && !error && !regionUnavailable && ready && !waiting && (
              <>
                <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceMuted }]}>
                  <Icon name="heart" size={28} color={colors.tint} />
                </View>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontWeight: "700",
                    fontSize: 20,
                    textAlign: "center",
                    color: colors.text,
                  }}
                >
                  {favoriteIds.length ? "Sin productos disponibles" : "Guarda tus favoritos"}
                </Text>
                <Text style={[styles.emptyText, { color: colors.icon }]}>{message}</Text>
                <TouchableOpacity
                  accessibilityRole="link"
                  onPress={() =>
                    router.push({
                      pathname: buyerPath("/(drawer)/(tabs)/(home)"),
                      params: { filtro: "todos" },
                    } as never)
                  }
                  style={[styles.retryButton, { backgroundColor: colors.tint }]}
                >
                  <Text style={[styles.retryText, { color: colors.onTint }]}>
                    Explorar productos
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <ProductCard
            product={item}
            columns={columns}
            onOpen={(product) => {
              if (activeScope.current === loaderScope && scopeKey !== null)
                setSheet({
                  productId: product.id,
                  scope: sheetScope,
                  instance: ++sheetSequence.current,
                  open: true,
                });
            }}
          />
        )}
      />
      {activeSheet ? (
        <ProductDetail
          // Isolate asynchronous product/offer reads per explicit open. Keep the closed
          // instance within this scope for its ordinary closing animation, but unmount on
          // a scope change; no hidden detail is mounted just because the region changed.
          key={`detail-${activeSheet.instance}`}
          layout="sheet"
          productId={activeSheet.open ? activeSheet.productId : null}
          onClose={() => {
            // A background refresh of the same logical region may replace loaderScope, but
            // must not block an in-flight close of the still-open instance.
            if (activeScope.current?.scopeKey !== scopeKey) return;
            setSheet((current) =>
              current?.scope === sheetScope && current.instance === activeSheet.instance
                ? { ...current, open: false }
                : current,
            );
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabs: { flexDirection: "row", padding: 4, borderRadius: 16, width: "100%", maxWidth: 460 },
  tab: {
    flex: 1,
    minHeight: 44,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  tabLabel: { fontSize: 14, fontWeight: "600", textAlign: "center", flexShrink: 1 },
  count: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  list: { paddingHorizontal: 10, paddingBottom: 24 },
  emptyList: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 24 },
  row: { justifyContent: "flex-start" },
  wide: { width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" },
  // The cards have 6 px of their own: with these 10 they start under the title.
  wideRow: { width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center", paddingHorizontal: 10 },
  listWide: { paddingHorizontal: 0, paddingBottom: 0, flexGrow: 1 },
  footer: { marginTop: "auto" },
  heading: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, gap: 12 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "600", letterSpacing: -0.5 },

  emptyState: { flex: 1, minHeight: 220, justifyContent: "center", alignItems: "center", gap: 14 },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: { maxWidth: 280, textAlign: "center", fontSize: 15, lineHeight: 22 },
  retryPanel: { alignItems: "center", gap: 8, paddingVertical: 12 },
  retryButton: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: "center" },
  retryText: { fontSize: 15, fontWeight: "600" },
});
