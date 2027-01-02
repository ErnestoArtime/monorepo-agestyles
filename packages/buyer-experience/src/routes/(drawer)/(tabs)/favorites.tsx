import { FollowedStores } from "../../../components/followed-stores";
import { ProductCard } from "../../../components/product-card";
import { WebFooter } from "../../../components/web-footer";
import { ProductDetail } from "../../../components/product-detail";
import { CONTENT_MAX, useResponsive } from "../../../hooks/use-responsive";
import { Colors } from "../../../constants/theme";
import { useFavorites } from "../../../context/favorites-context";
import { useRegion } from "../../../context/region-context";
import { useColorScheme } from "../../../hooks/use-color-scheme";
import { buyerPath, sdk } from "../../../config";
import { Icon } from "@agestyles/icons";
import { useFollows } from "../../../context/follows-context";
import { useRouter } from "expo-router";
import {
  listStoreProducts,
  type StoreOffer,
  type StoreOfferList,
} from "@agestyles/api-client/store";
import { storeLabel } from "../../../lib/storefront";
import { confirmedVariantLabels } from "../../../lib/card-variant-labels";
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

const PAGE_SIZE = 100;

async function favoriteStores(
  products: HttpTypes.StoreProduct[],
  regionId: string,
  isCurrent: () => boolean,
) {
  const sellers = new Map<string, Map<string, { name: string }>>();
  const offers = new Map<string, StoreOffer[]>();
  const limit = 100;
  for (let offset = 0, count = products.length ? 1 : 0; offset < count; offset += limit) {
    if (!isCurrent()) return null;
    const page = await sdk.client.fetch<StoreOfferList>("/store/offers", {
      query: {
        product_id: products.map((product) => product.id),
        region_id: regionId,
        fields: "+in_stock,+calculated_price,*seller",
        limit,
        offset,
      },
    });
    if (!isCurrent()) return null;
    count = page.count;
    for (const offer of page.offers) {
      const rows = offers.get(offer.product_id) ?? [];
      rows.push(offer);
      offers.set(offer.product_id, rows);
      if (!offer.seller) continue;
      const known = sellers.get(offer.product_id) ?? new Map<string, { name: string }>();
      sellers.set(offer.product_id, known.set(offer.seller_id, offer.seller));
    }
  }
  return new Map(
    products.map((product) => [
      product.id,
      {
        store_label: storeLabel([...(sellers.get(product.id)?.values() ?? [])]),
        available_variant_labels: confirmedVariantLabels(
          product.variants,
          offers.get(product.id) ?? [],
        ),
      },
    ]),
  );
}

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
  const { selectedRegion } = useRegion();
  const [products, setProducts] = useState<HttpTypes.StoreProduct[]>([]);
  const [loadedScope, setLoadedScope] = useState<number | null>(null);
  // Quick view belongs to the owner that opened it.
  const [sheet, setSheet] = useState<{ productId: string; scope: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorScope, setErrorScope] = useState<number | null>(null);
  const error = ready && errorScope === ownerScope;
  const requestId = useRef(0);
  const loaderScope = useMemo(
    () => ({ favoriteIds, ready, selectedRegion, ownerScope }),
    [favoriteIds, ready, selectedRegion, ownerScope],
  );
  const activeScope = useRef<typeof loaderScope | null>(null);

  const loadFavorites = useCallback(async (): Promise<void> => {
    // A retained retry handler from an old render must not replace the active request.
    if (activeScope.current !== loaderScope) return;
    const { favoriteIds, ready, selectedRegion, ownerScope } = loaderScope;
    const currentRequestId = ++requestId.current;
    const isCurrent = () =>
      activeScope.current === loaderScope && currentRequestId === requestId.current;
    if (!ready || !selectedRegion || favoriteIds.length === 0) {
      setProducts([]);
      setLoadedScope(ownerScope);
      setLoading(false);
      setErrorScope(null);
      return;
    }

    setLoading(true);
    setErrorScope(null);
    try {
      const wanted = new Set(favoriteIds);
      const found: HttpTypes.StoreProduct[] = [];
      let offset = 0;
      let total = Number.POSITIVE_INFINITY;
      while (offset < total && found.length < wanted.size) {
        if (!isCurrent()) return;
        const page = await listStoreProducts(sdk.client, {
          regionId: selectedRegion.id,
          limit: PAGE_SIZE,
          offset,
        });
        if (!isCurrent()) return;
        total = page.count;
        found.push(...page.products.filter((product) => wanted.has(product.id)));
        offset += page.products.length;
        if (page.products.length === 0) break;
      }
      if (!isCurrent()) return;
      // Which store sells each one, as in the catalog; without it the card still works (AG-162).
      const labels = await favoriteStores(found, selectedRegion.id, isCurrent).catch(() => null);
      if (!isCurrent()) return;
      setProducts(
        labels
          ? found.map((product) => ({
              ...product,
              metadata: { ...product.metadata, ...labels.get(product.id) },
            }))
          : found,
      );
      setLoadedScope(ownerScope);
    } catch {
      if (!isCurrent()) return;
      setErrorScope(ownerScope);
    } finally {
      if (isCurrent()) setLoading(false);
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

  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);

  // Even before the fetch effect clears state, do not paint a previous owner's products.
  const visibleProducts = ready && loadedScope === ownerScope ? products : [];
  const awaitingOwner = ready && favoriteIds.length > 0 && loadedScope !== ownerScope && !error;
  const waiting = !storageError && (!ready || loading || awaitingOwner);
  const message = waiting
    ? "Cargando tus favoritos…"
    : error
      ? "No se pudieron cargar tus favoritos. Vuelve a intentarlo."
      : favoriteIds.length === 0
        ? "Toca el corazón de un producto para encontrarlo aquí."
        : "Tus favoritos no están disponibles en esta región por ahora.";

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
            {storageError || error ? (
              <>
                <Text style={[styles.emptyText, { color: colors.text }]}>
                  {storageError ?? "No se pudieron cargar tus favoritos."}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Volver a cargar favoritos"
                  onPress={storageError ? retryOwner : () => void loadFavorites()}
                  style={[styles.retryButton, { backgroundColor: colors.tint }]}
                >
                  <Text style={[styles.retryText, { color: colors.onTint }]}>Reintentar</Text>
                </TouchableOpacity>
              </>
            ) : null}
            {!storageError && !error && ready && !waiting && (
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
            onOpen={(product) => setSheet({ productId: product.id, scope: ownerScope })}
          />
        )}
      />
      <ProductDetail
        layout="sheet"
        productId={ready && sheet?.scope === ownerScope ? sheet.productId : null}
        onClose={() => setSheet(null)}
      />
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
  retryButton: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: "center" },
  retryText: { fontSize: 15, fontWeight: "600" },
});
