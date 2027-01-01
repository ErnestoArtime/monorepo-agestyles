import { useShoppingHelp } from "../../../../components/shopping-help";
import { palette } from "@agestyles/design-tokens";
import { useTopCategories } from "../../../../hooks/use-top-categories";
import { withSubcategories } from "../../../../lib/subcategories";
import { useSectionHeader } from "../../../../components/use-section-header";
import { mediaVariant } from "@agestyles/api-client/media";
import { CatalogSkeleton, ProductGridSkeleton } from "../../../../components/catalog-skeleton";
import { ProductCard } from "../../../../components/product-card";
import {
  activeFilterCount,
  EMPTY_FILTERS,
  FilterPanel,
  priceBounds,
  type CatalogFilters,
} from "../../../../components/filter-panel";
import { ProductDetail } from "../../../../components/product-detail";
import { FollowStoreButton, StoreAlertSwitch } from "../../../../components/follow-store-button";
import { StoreClosedNotice } from "../../../../components/store-closed-notice";
import { StoreInfoPanel } from "../../../../components/store-info-panel";
import { StoreReviews } from "../../../../components/reviews";
import { useFollows } from "../../../../context/follows-context";
import { OfflineCopyNotice } from "../../../../components/offline-copy-notice";
import { isNetworkError } from "@agestyles/api-client/network";
import { loadReadCopy, saveReadCopy } from "../../../../lib/read-cache";
import { useStoreTemplate } from "../../../../hooks/use-store-template";
import { HomeCarousel, openBannerLink } from "../../../../components/home-carousel";
import { FeaturedRow } from "../../../../components/featured-row";
import { SortButton } from "../../../../components/sort-button";
import { PillGroup, SearchField, UiAccent, useAndroidTracking } from "@agestyles/ui-native";
import { AndroidAppLink } from "../../../../components/android-app-link";
import { WebFooter } from "../../../../components/web-footer";
import { CONTENT_MAX, useResponsive } from "../../../../hooks/use-responsive";
import { Colors } from "../../../../constants/theme";
import { useRegion } from "../../../../context/region-context";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { Icon } from "@agestyles/icons";
import {
  cardAsProduct,
  fetchCatalog,
  fetchHome,
  type CatalogCard,
  type CatalogPage,
  type HomeBanner,
} from "../../../../lib/storefront";
import { buyerHref, sdk } from "../../../../config";
import type { HttpTypes } from "@medusajs/types";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";

/** Products per page asked to the server (AG-34): the first screen loads fast, the rest on scroll. */
const PAGE_SIZE = 24;
/** The characteristic of the clothing and footwear families that tells who a product is for. */
const GENDER = "Género";
const GENDERS = ["Mujer", "Hombre", "Unisex", "Niños"];
/** On a slow connection the products are shown without waiting any longer for the banners. */
const HOME_PATIENCE_MS = 1500;
/** The rest of the filters when the category changes: in a browser the list is a new page. */
let changingCategory: { to: string; filters: CatalogFilters } | null = null;

export default function HomeScreen() {
  const help = useShoppingHelp();
  const intro = useCatalogIntro();
  const tracking = useAndroidTracking();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { selectedRegion, loading: regionLoading, error: regionError, reloadRegions } = useRegion();
  const router = useRouter();
  const { isWideWeb, contentWidth, columns: gridColumns } = useResponsive();
  const { fontScale } = useWindowDimensions();
  const follows = useFollows();
  // Quick view: a bottom sheet on phones, a centred dialog in a wide browser; both link to the page.
  const openProduct = (product: HttpTypes.StoreProduct) => setSheetProductId(product.id);

  // Server-side catalog (AG-34): filtered, sorted and paged by the API, only what can be bought now.
  const [items, setItems] = useState<CatalogCard[]>([]);
  const [count, setCount] = useState(0);
  const [facets, setFacets] = useState<CatalogPage["facets"]>({
    categories: [],
    colors: [],
    max_price: 0,
  });
  const [categoryOptions, setCategoryOptions] = useState<{ id: string; name: string }[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set while the list on screen is the last saved copy, not a fresh answer (AG-126).
  const [copyAt, setCopyAt] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [literal, setLiteral] = useState(false);
  const [searchInfo, setSearchInfo] = useState<CatalogPage["search"]>();
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // Order, category, price and colour (the right-hand «Filtros» panel and the category pills).
  const [filters, setFilters] = useState<CatalogFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const tree = useTopCategories();
  // Product opened in the bottom sheet (reference POS behaviour).
  const [sheetProductId, setSheetProductId] = useState<string | null>(null);
  // Home banners and «Destacados», managed from Negocio's administration.
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [featured, setFeatured] = useState<CatalogCard[]>([]);
  // The first screen waits briefly for the banners, so they do not push the products down (AG-159).
  const [homeSettled, setHomeSettled] = useState(false);
  // A store's own sections (its page only) and the one chosen.
  const [storeSections, setStoreSections] = useState<{ id: string; name: string }[]>([]);
  const [section, setSection] = useState<string | null>(null);
  // Filters opened from the side menu (categories with their subcategories, a store, novelties).
  const params = useLocalSearchParams<{
    filtro?: string;
    nombre?: string;
    ids?: string;
    tienda?: string;
    q?: string;
    talla?: string;
    color?: string;
    volver?: string;
  }>();
  const menuFilter = useMemo(() => {
    if (params.filtro === "categoria" && params.ids) {
      return {
        kind: "categoria" as const,
        label: params.nombre ?? "Categoría",
        ids: withSubcategories(params.ids.split(",").filter(Boolean), tree),
      };
    }
    if (params.filtro === "tienda" && params.tienda) {
      return { kind: "tienda" as const, label: params.nombre ?? "Tienda", seller: params.tienda };
    }
    // A link a store shared from Negocio (AG-227): only those products, only what it sells now.
    if (params.filtro === "seleccion" && params.tienda && params.ids) {
      return {
        kind: "seleccion" as const,
        label: params.nombre ? `Selección de ${params.nombre}` : "Selección",
        seller: params.tienda,
        productIds: params.ids,
      };
    }
    if (params.filtro === "novedades") return { kind: "novedades" as const, label: "Novedades" };
    return null;
  }, [params.filtro, params.ids, params.nombre, params.tienda, tree]);
  const selectedCategory = menuFilter?.kind === "categoria" ? menuFilter.ids[0] : filters.category;
  const panelFilters = { ...filters, category: selectedCategory ?? null };
  const categoryList = useMemo(() => tree.flatMap((c) => [c, ...c.children]), [tree]);
  const categories = useMemo(() => {
    const labels = new Map(categoryOptions.map((c) => [c.id, c.name]));
    if (menuFilter?.kind !== "tienda" && menuFilter?.kind !== "seleccion")
      for (const c of categoryList) labels.set(c.id, c.name);
    if (menuFilter?.kind === "categoria" && menuFilter.ids[0])
      labels.set(menuFilter.ids[0], menuFilter.label);
    return Array.from(labels, ([value, label]) => ({ value, label }));
  }, [categoryOptions, categoryList, menuFilter]);
  // A browser adds a step for «Atrás»; the app stays on its screen, which has its own way back.
  // So does the browser with the filters open: they belong to this page and are still in use.
  const newPage = Platform.OS === "web" && !filtersOpen;
  const openList = (target: { filtro: string; nombre?: string; ids?: string; tienda?: string }) =>
    newPage
      ? router.push(buyerHref({ pathname: "/(drawer)/(tabs)/(home)", params: target }))
      : router.setParams(target);
  const changeFilters = (next: CatalogFilters) => {
    if (
      next.category === selectedCategory ||
      menuFilter?.kind === "tienda" ||
      menuFilter?.kind === "seleccion" ||
      menuFilter?.kind === "novedades"
    ) {
      setFilters(menuFilter?.kind === "categoria" ? { ...next, category: null } : next);
      return;
    }
    const target = categories.find((c) => c.value === next.category);
    const ids = target
      ? (categoryList.find((c) => c.id === target.value)?.ids ?? [target.value]).join(",")
      : undefined;
    const kept = { ...next, category: null, color: null, size: null, brand: null, specs: {} };
    changingCategory = { to: ids ?? "todos", filters: kept };
    if (!newPage) setFilters(kept);
    openList({ filtro: target ? "categoria" : "todos", nombre: target?.label, ids });
  };
  const setSelectedCategory = (category: string | null) =>
    changeFilters({ ...filters, category, color: null, size: null, brand: null, specs: {} });
  const isListing = Boolean(menuFilter) || params.filtro === "todos";
  const selectedLabel = categories.find((c) => c.value === filters.category)?.label;
  const listingTitle =
    selectedLabel && menuFilter
      ? menuFilter.label + " · " + selectedLabel
      : menuFilter?.label || "Todos los productos";
  const backHome = useCallback(
    () =>
      router.setParams({
        filtro: undefined,
        ids: undefined,
        nombre: undefined,
        tienda: undefined,
        volver: undefined,
      }),
    [router],
  );
  // A store goes back to where it was opened: a product, a list or «Tiendas» (AG-161).
  const origin = params.volver;
  const goBack = useCallback(() => {
    if ((origin === "producto" || origin === "lista") && router.canGoBack()) {
      router.back();
      return;
    }
    backHome();
    if (origin === "tiendas") router.navigate(buyerHref("/(drawer)/(tabs)/stores"));
  }, [backHome, origin, router]);
  useSectionHeader(
    isListing ? listingTitle : null,
    "Inicio",
    goBack,
    origin === "producto"
      ? "Volver al producto"
      : origin === "tiendas"
        ? "Volver a Tiendas"
        : origin === "lista"
          ? "Volver"
          : undefined,
  );

  useEffect(() => {
    const change = changingCategory;
    changingCategory = null;
    if (change && change.to === (params.ids ?? params.filtro)) {
      setFilters(change.filters);
      return;
    }
    // Opening a page from the menu starts from a clean list.
    // Excepto cuando llega una búsqueda (params.q): no borrarla, que
    // el efecto de q de abajo la aplica.
    setFilters({ ...EMPTY_FILTERS, size: params.talla || null, color: params.color || null });
    if (!params.q) {
      setSearchTerm("");
      setDebouncedSearch("");
    }
    setSection(null);
  }, [params.filtro, params.ids, params.tienda, params.q, params.talla, params.color]);

  // Búsqueda que llega desde el sidebar o el drawer: ?q=texto.
  // Va después del efecto de limpieza para que q no se borre.
  useEffect(() => {
    setLiteral(false);
    setSearchTerm(params.q ?? "");
    setDebouncedSearch((params.q ?? "").trim());
  }, [params.q]);

  // A store's page shows its cover, logo and description above its products.
  const [storeProfile, setStoreProfile] = useState<{
    id: string;
    name: string;
    description?: string | null;
    logo?: string | null;
    banner?: string | null;
  } | null>(null);
  useEffect(() => {
    const sellerId = menuFilter?.kind === "tienda" ? menuFilter.seller : null;
    if (!sellerId) {
      setStoreProfile(null);
      return;
    }
    let active = true;
    sdk.client
      .fetch<{ seller: NonNullable<typeof storeProfile> }>(`/store/sellers/${sellerId}`, {
        query: { fields: "id,name,description,logo,banner" },
      })
      .then(({ seller }) => {
        if (active) setStoreProfile(seller);
      })
      .catch(() => {
        if (active) setStoreProfile(null);
      });
    return () => {
      active = false;
    };
  }, [menuFilter]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const query = useMemo(() => {
    if (!selectedRegion) return null;
    const { min, max } = priceBounds(filters);
    return {
      regionId: selectedRegion.id,
      q: debouncedSearch || undefined,
      ...(literal && debouncedSearch ? { literal: true } : {}),
      categoryIds: filters.category
        ? [filters.category]
        : menuFilter?.kind === "categoria"
          ? menuFilter.ids
          : undefined,
      sellerId:
        menuFilter?.kind === "tienda" || menuFilter?.kind === "seleccion"
          ? menuFilter.seller
          : undefined,
      productIds: menuFilter?.kind === "seleccion" ? menuFilter.productIds : undefined,
      section: menuFilter?.kind === "tienda" && section ? section : undefined,
      minPrice: min ?? undefined,
      maxPrice: max ?? undefined,
      color: filters.color ?? undefined,
      size: filters.size ?? undefined,
      brand: filters.brand ?? undefined,
      onSale: filters.onSale || undefined,
      specs: filters.specs,
      sort:
        filters.sort === "featured" && menuFilter?.kind === "novedades" ? "newest" : filters.sort,
      limit: PAGE_SIZE,
    } as const;
  }, [debouncedSearch, filters, menuFilter, section, selectedRegion, literal]);

  // Only the latest request may write the list (fast typing, quick filter changes).
  // Another store or category is another page: it opens at the top, not where the last one was.
  const list = useRef<FlatList>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [params.filtro, params.ids, params.tienda]);

  // Another category, store or section is another list: until it arrives its place is kept,
  // instead of showing the products of the previous one as if they were its own (AG-210).
  const pageKey = JSON.stringify([
    query?.categoryIds,
    query?.sellerId,
    query?.section,
    query?.productIds,
  ]);
  const [shownPage, setShownPage] = useState(pageKey);
  const stale = shownPage !== pageKey;

  const requestId = useRef(0);
  const loadFirstPage = useCallback(async () => {
    if (!query) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setSearchInfo(undefined);
    setError(null);
    // Searches are not kept: only the lists a buyer comes back to (home, categories, stores).
    const { q: _search, ...listing } = query;
    const thisPage = JSON.stringify([
      query.categoryIds,
      query.sellerId,
      query.section,
      query.productIds,
    ]);
    const copyKey = _search ? null : `catalog:${JSON.stringify(listing)}`;
    try {
      const page = await fetchCatalog({ ...query, offset: 0 });
      if (id !== requestId.current) return;
      setCopyAt(null);
      if (copyKey) void saveReadCopy(copyKey, page);
      setItems(page.products);
      setShownPage(thisPage);
      setCount(page.count);
      setFacets(page.facets);
      setSearchInfo(page.search);
      if (!query.categoryIds && !query.q) setCategoryOptions(page.facets.categories);
      setLoadedOnce(true);
    } catch (err) {
      if (id !== requestId.current) return;
      const copy =
        copyKey && isNetworkError(err)
          ? await loadReadCopy<Awaited<ReturnType<typeof fetchCatalog>>>(copyKey)
          : null;
      if (id !== requestId.current) return;
      if (copy) {
        setItems(copy.data.products);
        setShownPage(thisPage);
        setCount(copy.data.count);
        setFacets(copy.data.facets);
        if (!query.categoryIds) setCategoryOptions(copy.data.facets.categories);
        setCopyAt(copy.at);
        setLoadedOnce(true);
        return;
      }
      console.error("Failed to fetch products:", err);
      setError("No se pudieron cargar los productos. Inténtalo de nuevo.");
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [query]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage, reloadKey]);

  const loadMore = async () => {
    if (!query || loading || stale || loadingMore || items.length >= count) return;
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const page = await fetchCatalog({ ...query, offset: items.length });
      if (id !== requestId.current) return;
      setItems((current) => {
        const seen = new Set(current.map((card) => card.id));
        return [...current, ...page.products.filter((card) => !seen.has(card.id))];
      });
      setCount(page.count);
    } catch (err) {
      console.error("Failed to fetch more products:", err);
    } finally {
      setLoadingMore(false);
    }
  };

  // The marketplace home, or the store's own banners and featured products on its page.
  const homeSellerId = menuFilter?.kind === "tienda" ? menuFilter.seller : null;
  // The look the store chose for its page (AG-125): accent, header and card shape.
  const look = useStoreTemplate(homeSellerId);
  const columns = look.horizontal ? Math.max(1, Math.floor(gridColumns / 2)) : gridColumns;
  const regionId = selectedRegion?.id;
  const selectionSeller = menuFilter?.kind === "seleccion" ? menuFilter.seller : null;
  const [storeTotal, setStoreTotal] = useState<{
    seller: string;
    region: string;
    count: number;
  } | null>(null);
  const total =
    storeTotal && storeTotal.seller === selectionSeller && storeTotal.region === regionId
      ? storeTotal.count
      : null;
  const storeLink =
    total && total > 1 ? `Ver los ${total} productos de la tienda` : "Ver toda la tienda";
  const openFullStore = () => {
    if (!selectionSeller) return;
    router.setParams({
      filtro: "tienda",
      tienda: selectionSeller,
      ids: undefined,
      q: undefined,
      talla: undefined,
      color: undefined,
    });
  };
  // Only clear content when changing storefront. A refresh keeps the current slide mounted.
  useEffect(() => {
    setBanners([]);
    setFeatured([]);
    setStoreSections([]);
  }, [regionId, homeSellerId]);

  useEffect(() => {
    if (!regionId) return;
    let active = true;
    // A selection has no home banners. Use that request for the seller total instead,
    // without delaying the shared products or making the link depend on the response.
    if (selectionSeller) {
      setHomeSettled(true);
      setStoreTotal(null);
      fetchCatalog({ regionId, sellerId: selectionSeller, limit: 1 })
        .then(({ count }) => {
          if (active) setStoreTotal({ seller: selectionSeller, region: regionId, count });
        })
        .catch(() => {
          /* The full store link still works without a count. */
        });
      return () => {
        active = false;
      };
    }
    const patience = setTimeout(() => setHomeSettled(true), HOME_PATIENCE_MS);
    fetchHome(regionId, homeSellerId)
      .then((home) => {
        if (!active) return;
        setBanners(home.banners);
        setFeatured(home.featured);
        setStoreSections(home.sections ?? []);
      })
      .catch(() => {
        // Keep the last valid content for this storefront on a transient failure.
      })
      .finally(() => {
        if (active) setHomeSettled(true);
      });
    return () => {
      active = false;
      clearTimeout(patience);
    };
  }, [regionId, reloadKey, homeSellerId, selectionSeller]);

  // Phones: the search box is the first thing on the home page, and while searching or filtering
  // the results follow it, without the notice, the banners or «Destacados» in between (AG-161).
  const searchFirst = !isWideWeb && !isListing;
  const searching =
    searchFirst &&
    Boolean(debouncedSearch || activeFilterCount(panelFilters) > 0 || filters.sort !== "featured");

  // Inside a main category: its parts (Ropa, Calzado…) one tap away, and who it is for (AG-163).
  const branch =
    menuFilter?.kind === "categoria"
      ? tree.find(
          (top) =>
            top.children.length > 0 &&
            (top.id === selectedCategory ||
              top.children.some((child) => child.id === selectedCategory)),
        )
      : undefined;
  const gender = (facets.specifications ?? []).find((facet) => facet.key === GENDER);
  const chosenGender = filters.specs[GENDER] ?? null;
  const genderOptions = GENDERS.filter(
    (value) => value === chosenGender || gender?.values.some((entry) => entry.value === value),
  );
  const setGender = (value: string) =>
    setFilters((current) => {
      const { [GENDER]: _previous, ...specs } = current.specs;
      return { ...current, specs: value === "__all__" ? specs : { ...specs, [GENDER]: value } };
    });

  const products = useMemo(
    () => (stale ? [] : items.map((card) => cardAsProduct(card, !homeSellerId))),
    [items, homeSellerId, stale],
  );
  const directOffers = useMemo(
    () => new Map(items.map((card) => [card.id, card.direct_offer_id ?? undefined])),
    [items],
  );
  const onRefresh = () => {
    setRefreshing(true);
    setReloadKey((key) => key + 1);
  };

  const openBanner = (banner: HomeBanner) =>
    openBannerLink(banner, {
      category: (id, name) => openList({ filtro: "categoria", ids: id, nombre: name }),
      product: (id) => setSheetProductId(id),
      seller: (id, name) => openList({ filtro: "tienda", tienda: id, nombre: name }),
    });

  if (regionLoading) {
    return <CatalogSkeleton />;
  }

  if (!selectedRegion || regionError) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.statePanel,
            { backgroundColor: colors.cardBackground, borderColor: colors.border },
          ]}
        >
          <Icon name="refresh" size={28} color={colors.tint} />
          <Text style={[styles.stateTitle, { color: colors.text, letterSpacing: tracking }]}>
            No pudimos preparar la tienda
          </Text>
          <Text style={[styles.errorText, { color: colors.icon, letterSpacing: tracking }]}>
            {regionError ?? "No hay una región de compra disponible en este momento."}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Volver a cargar las regiones"
            onPress={() => void reloadRegions()}
            style={[styles.retryButton, { backgroundColor: colors.tint }]}
          >
            <Text style={[styles.retryText, { color: colors.onTint, letterSpacing: tracking }]}>
              Reintentar
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if ((!loadedOnce && (loading || !error)) || (loadedOnce && !homeSettled)) {
    return <CatalogSkeleton />;
  }

  if (error && !loadedOnce) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.statePanel,
            { backgroundColor: colors.cardBackground, borderColor: colors.border },
          ]}
        >
          <Icon name="refresh" size={28} color={colors.tint} />
          <Text style={[styles.stateTitle, { color: colors.text, letterSpacing: tracking }]}>
            El catálogo está tardando un poco más de lo habitual
          </Text>
          <Text style={[styles.errorText, { color: colors.icon, letterSpacing: tracking }]}>
            {error}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => void loadFirstPage()}
            style={[styles.retryButton, { backgroundColor: colors.tint }]}
          >
            <Text style={[styles.retryText, { color: colors.onTint, letterSpacing: tracking }]}>
              Reintentar
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const searchArea = (
    <View ref={intro.search} style={[styles.searchArea, isWideWeb && styles.searchAreaWide]}>
      <View style={styles.searchRow}>
        <View style={styles.searchInput}>
          <SearchField
            value={searchTerm}
            onChangeText={(text) => {
              setLiteral(false);
              setSearchTerm(text);
            }}
            placeholder={fontScale >= 1.2 ? "Buscar" : "Buscar productos"}
            accessibilityLabel="Buscar productos"
          />
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={
            activeFilterCount(panelFilters)
              ? `Filtros, ${activeFilterCount(panelFilters)} activos`
              : "Filtros"
          }
          onPress={() => setFiltersOpen(true)}
          style={[
            styles.filterButton,
            isWideWeb && { minHeight: 40, borderRadius: 12 },
            { borderColor: colors.border, backgroundColor: colors.cardBackground },
          ]}
        >
          <Icon name="sliders" size={18} color={colors.text} />
          <Text style={[styles.filterText, { color: colors.text }]}>Filtros</Text>
          {activeFilterCount(panelFilters) ? (
            <View style={[styles.filterBadge, { backgroundColor: colors.tint }]}>
              <Text style={[styles.filterBadgeText, { color: colors.onTint }]}>
                {activeFilterCount(panelFilters)}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>
    </View>
  );

  // A category, a store, «Novedades» or «Todos los productos» open as their own page,
  // without the home hero.

  return (
    <UiAccent pairs={look.accent}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <FlatList
          ref={list}
          data={products}
          key={`grid-${columns}`}
          keyExtractor={(item) => item.id}
          numColumns={columns}
          // The list fails, and the page stays blank, with this style and a single column (AG-202).
          columnWrapperStyle={columns > 1 ? [styles.row, isWideWeb && styles.wide] : undefined}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={5}
          removeClippedSubviews={true}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View
              style={[
                styles.header,
                ((isListing && !isWideWeb && !storeProfile) || searchFirst) && { paddingTop: 16 },
                isWideWeb && [styles.wide, styles.wideHeader],
              ]}
            >
              {copyAt ? (
                <OfflineCopyNotice at={copyAt} onRetry={() => void loadFirstPage()} />
              ) : null}
              {isListing && (isWideWeb || storeProfile) ? (
                <View ref={intro.title} style={styles.listingHeader}>
                  {isWideWeb && (
                    <TouchableOpacity
                      accessibilityRole="link"
                      onPress={backHome}
                      style={styles.listingBack}
                    >
                      <Icon name="arrowLeft" size={16} color={colors.tint} />
                      <Text style={[styles.listingBackText, { color: colors.tint }]}>Inicio</Text>
                    </TouchableOpacity>
                  )}
                  {storeProfile ? (
                    <>
                      <View
                        style={[
                          styles.storeHero,
                          { backgroundColor: colors.cardBackground, borderColor: colors.border },
                        ]}
                      >
                        {storeProfile.banner ? (
                          <View
                            style={[
                              styles.storeCover,
                              isWideWeb && styles.storeCoverWide,
                              { backgroundColor: colors.surfaceMuted },
                            ]}
                          >
                            <Image
                              source={{
                                uri: mediaVariant(storeProfile.banner, isWideWeb ? 1600 : 800),
                              }}
                              style={styles.fill}
                              contentFit="cover"
                              accessibilityIgnoresInvertColors
                            />
                          </View>
                        ) : null}
                        <View
                          style={[
                            styles.storeIdentity,
                            look.header === "centrado" && styles.storeIdentityCentered,
                          ]}
                        >
                          <View
                            style={[
                              styles.storeActions,
                              look.header === "centrado" && styles.storeActionsCentered,
                            ]}
                          >
                            {look.header === "texto" ? null : (
                              <View
                                style={[
                                  styles.storeLogo,
                                  storeProfile.banner ? styles.overlap : null,
                                  {
                                    backgroundColor: colors.surfaceMuted,
                                    borderColor: colors.cardBackground,
                                  },
                                ]}
                              >
                                {storeProfile.logo ? (
                                  <Image
                                    source={{ uri: mediaVariant(storeProfile.logo, 400) }}
                                    style={styles.fill}
                                    contentFit="cover"
                                    accessibilityLabel={`Logo de ${storeProfile.name}`}
                                  />
                                ) : (
                                  <Icon name="store" size={30} color={colors.tint} />
                                )}
                              </View>
                            )}
                            <FollowStoreButton
                              store={{
                                id: storeProfile.id,
                                name: storeProfile.name,
                                logo: storeProfile.logo,
                              }}
                            />
                          </View>
                          <Text
                            accessibilityRole="header"
                            style={[
                              styles.storeName,
                              { color: colors.text },
                              look.header === "centrado" && styles.textCentered,
                            ]}
                          >
                            {storeProfile.name}
                          </Text>
                          {storeProfile.description ? (
                            <Text
                              style={[
                                styles.storeDescription,
                                { color: colors.icon },
                                look.header === "centrado" && styles.textCentered,
                              ]}
                            >
                              {storeProfile.description}
                            </Text>
                          ) : null}
                        </View>
                        {follows.isFollowing(storeProfile.id) ? (
                          <View style={[styles.storeAlert, { borderColor: colors.border }]}>
                            <StoreAlertSwitch
                              store={{ id: storeProfile.id, name: storeProfile.name }}
                            />
                          </View>
                        ) : null}
                      </View>
                      <StoreClosedNotice sellerId={storeProfile.id} />
                      <StoreInfoPanel sellerId={storeProfile.id} />
                      <StoreReviews sellerId={storeProfile.id} />
                    </>
                  ) : (
                    <Text
                      accessibilityRole="header"
                      style={[styles.listingTitle, { color: colors.text }]}
                    >
                      {listingTitle}
                    </Text>
                  )}
                </View>
              ) : null}
              {homeSellerId && banners.length ? (
                <View ref={intro.cover} style={[styles.carousel, styles.storeCarousel]}>
                  <HomeCarousel
                    refreshing={refreshing}
                    banners={banners}
                    height={isWideWeb ? 320 : 200}
                    onOpen={openBanner}
                  />
                </View>
              ) : null}
              {searchFirst ? searchArea : null}
              {isWideWeb || isListing || searching ? null : (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityHint="Abre cómo contactar con AgeStyles"
                  onPress={() => help("", "contact")}
                  style={[styles.betaNotice, { backgroundColor: colors.surfaceMuted }]}
                >
                  <Icon name="help" size={16} color={colors.tint} />
                  <Text style={[styles.betaCopy, { color: colors.text }]}>
                    AgeStyles está en fase piloto. Los pedidos son reales; si algo falla,{" "}
                    <Text style={{ color: colors.tint, fontWeight: "700" }}>avísanos</Text>.
                  </Text>
                </TouchableOpacity>
              )}
              {isListing || searching ? null : banners.length ? (
                <>
                  <View ref={intro.cover} style={styles.carousel}>
                    <HomeCarousel
                      refreshing={refreshing}
                      banners={banners}
                      height={isWideWeb ? 380 : 220}
                      onOpen={openBanner}
                    />
                  </View>
                  {isWideWeb ? null : <AndroidAppLink />}
                </>
              ) : (
                <>
                  <View
                    ref={intro.fallback}
                    style={[
                      styles.hero,
                      isWideWeb && styles.heroWide,
                      { backgroundColor: palette.nightBlue },
                    ]}
                  >
                    <View style={styles.heroCopy}>
                      <Text
                        style={[
                          styles.heroTitle,
                          isWideWeb && styles.heroTitleWide,
                          { color: palette.white },
                        ]}
                      >
                        Explora las tiendas
                      </Text>
                      <Text
                        style={[
                          styles.heroDescription,
                          isWideWeb && styles.heroDescriptionWide,
                          { color: palette.white },
                        ]}
                      >
                        Compara precios y encuentra tu próxima compra.
                      </Text>
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => openList({ filtro: "todos" })}
                        style={styles.heroButton}
                      >
                        <Text style={styles.heroLink}>
                          Ver catálogo{" "}
                          <Icon name="arrowRight" size={14} color={palette.nightBlue} />
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {products[0]?.thumbnail ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={"Ver " + products[0].title}
                        onPress={() => openProduct(products[0])}
                        style={[styles.heroImageFrame, isWideWeb && styles.heroImageFrameWide]}
                      >
                        <Image
                          source={{ uri: mediaVariant(products[0].thumbnail, 800) }}
                          style={[styles.heroImage, { backgroundColor: colors.imagePlaceholder }]}
                          contentFit="cover"
                          contentPosition="top"
                        />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {isWideWeb ? null : <AndroidAppLink />}
                </>
              )}
              {(isListing && !homeSellerId) ||
              debouncedSearch ||
              activeFilterCount(panelFilters) ? null : (
                <FeaturedRow
                  cards={featured}
                  tileWidth={isWideWeb ? 250 : 172}
                  onOpen={openProduct}
                />
              )}
              {selectionSeller ? (
                <TouchableOpacity
                  accessibilityRole="link"
                  accessibilityLabel={storeLink}
                  onPress={openFullStore}
                  style={[
                    styles.selectionLink,
                    { backgroundColor: colors.cardBackground, borderColor: colors.border },
                  ]}
                >
                  <Icon name="store" size={22} color={colors.tint} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ color: colors.icon, fontSize: 13 }}>
                      Estás viendo una selección compartida
                    </Text>
                    <Text style={{ color: colors.tint, fontSize: 16, fontWeight: "600" }}>
                      {storeLink}
                    </Text>
                  </View>
                  <Icon name="arrowRight" size={20} color={colors.tint} />
                </TouchableOpacity>
              ) : null}
              {searchFirst ? null : searchArea}
              {homeSellerId && storeSections.length ? (
                // A store's page groups its products by its own sections.
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  <PillGroup
                    accessibilityLabel="Secciones de la tienda"
                    value={section ?? "__all__"}
                    onChange={(value) => setSection(value === "__all__" ? null : value)}
                    options={[
                      { value: "__all__", label: "Todos los productos" },
                      ...storeSections.map((entry) => ({ value: entry.id, label: entry.name })),
                    ]}
                  />
                </ScrollView>
              ) : categories.length > 0 && menuFilter?.kind !== "categoria" ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  <PillGroup
                    accessibilityLabel="Categorías"
                    value={selectedCategory ?? "__all__"}
                    onChange={(value) => setSelectedCategory(value === "__all__" ? null : value)}
                    options={[
                      {
                        value: "__all__",
                        label: selectionSeller ? "Toda la selección" : "Todos los productos",
                      },
                      ...categories,
                    ]}
                  />
                </ScrollView>
              ) : null}
              {branch ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  <PillGroup
                    accessibilityLabel={`Partes de ${branch.name}`}
                    value={selectedCategory ?? branch.id}
                    onChange={(value) => {
                      if (value !== selectedCategory) setSelectedCategory(value);
                    }}
                    options={[
                      { value: branch.id, label: "Todo" },
                      ...branch.children.map((child) => ({ value: child.id, label: child.name })),
                    ]}
                  />
                </ScrollView>
              ) : null}
              {menuFilter?.kind === "categoria" && (genderOptions.length > 1 || chosenGender) ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  <PillGroup
                    accessibilityLabel="Para quién"
                    value={chosenGender ?? "__all__"}
                    onChange={setGender}
                    options={[
                      { value: "__all__", label: "Para todos" },
                      ...genderOptions.map((value) => ({ value, label: value })),
                    ]}
                  />
                </ScrollView>
              ) : null}
              {searchInfo?.corrected && searchInfo.original === searchTerm.trim() && !loading ? (
                <View style={styles.correction}>
                  <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>
                    Resultados para{" "}
                    <Text style={{ fontWeight: "700" }}>«{searchInfo.corrected}»</Text>
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setLiteral(true)}
                    style={styles.searchAction}
                  >
                    <Text style={{ color: colors.tint, fontWeight: "600" }}>
                      Buscar «{searchInfo.original}» sin corregir
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View ref={intro.heading} style={styles.sectionHeading}>
                <View style={styles.sectionCopy}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    {isListing
                      ? "Productos"
                      : searchTerm || selectedCategory
                        ? "Resultados del catálogo"
                        : "Descubre algo especial"}
                  </Text>
                  <Text style={[styles.resultCount, { color: colors.icon }]}>
                    {loading || stale
                      ? "Buscando…"
                      : `${count} ${count === 1 ? "producto" : "productos"}`}
                  </Text>
                </View>
                <SortButton
                  value={query?.sort ?? filters.sort}
                  onChange={(sort) => setFilters((current) => ({ ...current, sort }))}
                />
              </View>
            </View>
          }
          renderItem={({ item, index }) => (
            <ProductCard
              index={index}
              product={item}
              hideStore={!!homeSellerId}
              onOpen={openProduct}
              columns={columns}
              directOfferId={directOffers.get(item.id)}
            />
          )}
          contentContainerStyle={styles.listContent}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.6}
          ListFooterComponent={
            <>
              {loadingMore ? (
                <View style={styles.moreLoading}>
                  <ActivityIndicator color={colors.tint} />
                  <Text style={[styles.resultCount, { color: colors.icon }]}>Cargando más…</Text>
                </View>
              ) : null}
              {isWideWeb ? <WebFooter /> : null}
            </>
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.tint} />
          }
          ListEmptyComponent={
            stale && !error ? (
              <ProductGridSkeleton columns={columns} />
            ) : stale ? (
              <View style={styles.emptyContainer}>
                <Text style={[styles.emptyText, { color: colors.text }]}>{error}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => void loadFirstPage()}
                  style={[styles.retryButton, { backgroundColor: colors.tint }]}
                >
                  <Text style={[styles.retryText, { color: colors.onTint }]}>Reintentar</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.emptyContainer}>
                  <Icon name="search" size={24} color={colors.icon} />
                  <Text style={[styles.emptyText, { color: colors.text }]}>
                    {debouncedSearch
                      ? `No encontramos resultados para «${debouncedSearch}»`
                      : isListing && !searchTerm && !activeFilterCount(panelFilters)
                        ? "Ahora mismo no hay productos disponibles aquí. Vuelve pronto."
                        : !debouncedSearch && !activeFilterCount(panelFilters)
                          ? "Aún no hay productos disponibles"
                          : "Ningún producto coincide con estos filtros"}
                  </Text>
                  {debouncedSearch && searchTerm.trim() === debouncedSearch && !loading ? (
                    <>
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => help(debouncedSearch)}
                        style={{ padding: 12 }}
                      >
                        <Text style={{ color: colors.tint, fontWeight: "700" }}>
                          Ayúdame a buscar en todas las tiendas
                        </Text>
                      </TouchableOpacity>
                      {searchInfo?.alternatives.length ? (
                        <>
                          <Text style={{ color: colors.icon }}>Explora otras categorías</Text>
                          <View style={styles.alternatives}>
                            {searchInfo.alternatives.map((category) => (
                              <TouchableOpacity
                                accessibilityRole="button"
                                key={category.id}
                                style={[
                                  styles.searchAction,
                                  {
                                    borderWidth: 1,
                                    borderRadius: 22,
                                    borderColor: colors.tint,
                                    paddingHorizontal: 16,
                                  },
                                ]}
                                onPress={() => {
                                  setLiteral(false);
                                  setSearchTerm("");
                                  setDebouncedSearch("");
                                  setFilters((current) => ({ ...current, category: category.id }));
                                }}
                              >
                                <Text style={{ color: colors.tint, fontWeight: "600" }}>
                                  {category.name}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </>
                      ) : null}
                      <TouchableOpacity
                        accessibilityRole="button"
                        style={styles.searchAction}
                        onPress={() => {
                          setSearchTerm("");
                          setDebouncedSearch("");
                          setLiteral(false);
                        }}
                      >
                        <Text style={{ color: colors.tint, fontWeight: "600" }}>
                          Quitar la búsqueda
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>
                {!loading &&
                searchInfo?.featured?.length &&
                searchInfo.original === searchTerm.trim() ? (
                  <View style={isWideWeb && styles.wide}>
                    <FeaturedRow
                      title="Productos destacados"
                      cards={searchInfo.featured}
                      tileWidth={isWideWeb ? (contentWidth - 20) / gridColumns : 172}
                      onOpen={openProduct}
                      hideStore={!!homeSellerId}
                    />
                  </View>
                ) : null}
              </>
            )
          }
        />
        <FilterPanel
          visible={filtersOpen}
          filters={panelFilters}
          onChange={changeFilters}
          onClose={() => setFiltersOpen(false)}
          categories={categories}
          colors={facets.colors}
          sizes={facets.sizes ?? []}
          brands={facets.brands ?? []}
          hasSales={facets.on_sale}
          specifications={facets.specifications ?? []}
          maxPriceHint={facets.max_price}
          resultCount={count}
        />
        <ProductDetail
          layout="sheet"
          productId={sheetProductId}
          onClose={() => setSheetProductId(null)}
        />
      </View>
    </UiAccent>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  header: {
    width: "100%",
    paddingBottom: 8,
  },
  selectionLink: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 12,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  searchArea: { marginHorizontal: 16, marginBottom: 12 },
  betaNotice: {
    minHeight: 44,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 18,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  betaCopy: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  hero: {
    minHeight: 212,
    marginHorizontal: 16,
    borderRadius: 16,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "stretch",
  },
  heroCopy: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    gap: 12,
  },
  heroTitle: {
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.6,
    fontWeight: "600",
  },
  heroDescription: {
    maxWidth: 230,
    fontSize: 13,
    lineHeight: 19,
    opacity: 0.9,
  },
  heroButton: {
    backgroundColor: palette.ivory,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 22,
    alignSelf: "flex-start",
  },
  heroLink: { color: palette.nightBlue, fontSize: 13, fontWeight: "600" },
  heroImageFrame: {
    width: "40%",
    overflow: "hidden",
  },
  // Out of the flow: with height 100% Android let the photo set the height of the whole cover.
  heroImage: { ...StyleSheet.absoluteFillObject },
  carousel: { marginHorizontal: 16 },
  storeCarousel: { marginBottom: 6 },
  fill: { width: "100%", height: "100%" },
  storeHero: {
    marginTop: 6,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  storeCover: { aspectRatio: 3 },
  storeCoverWide: { aspectRatio: undefined, height: 224 },
  storeIdentity: { gap: 5, paddingHorizontal: 16, paddingBottom: 14, paddingTop: 10 },
  storeActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  overlap: { marginTop: -38 },
  storeIdentityCentered: { alignItems: "center" },
  storeActionsCentered: { flexDirection: "column", justifyContent: "center" },
  textCentered: { textAlign: "center" },
  storeName: { fontSize: 22, fontWeight: "700", letterSpacing: -0.5 },
  storeLogo: {
    width: 60,
    height: 60,
    borderRadius: 18,
    borderWidth: 3,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },

  storeAlert: {
    marginHorizontal: 16,
    marginBottom: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  storeDescription: { fontSize: 14, lineHeight: 20 },
  moreLoading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 20,
  },
  categoryList: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
    gap: 8,
  },
  menuFilter: {
    alignSelf: "flex-start",
    marginHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    marginBottom: 10,
  },
  categoryText: {
    fontSize: 13,
    fontWeight: "500",
  },
  sectionHeading: {
    paddingHorizontal: 16,
    marginTop: 27,
    marginBottom: 9,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  sectionCopy: { flex: 1, minWidth: 0, gap: 2 },
  sectionTitle: {
    fontSize: 21,
    letterSpacing: -0.35,
    fontWeight: "600",
    flexShrink: 1,
  },
  resultCount: {
    fontSize: 12,
    flexShrink: 0,
  },
  listContent: {
    paddingBottom: 20,
  },
  wide: { width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" },
  wideHeader: { paddingTop: 20 },
  searchAreaWide: { marginTop: 16, maxWidth: 660 },
  listingHeader: { marginHorizontal: 16, marginTop: 18, marginBottom: 14, gap: 6 },
  listingBack: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    minHeight: 32,
  },
  listingBackText: { fontSize: 14, fontWeight: "600" },
  listingTitle: { fontSize: 30, lineHeight: 36, fontWeight: "700", letterSpacing: -0.5 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  searchInput: { flex: 1 },
  filterButton: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 23,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filterText: { fontSize: 15, fontWeight: "600" },
  filterBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBadgeText: { fontSize: 12, fontWeight: "700" },
  heroWide: { minHeight: 340, borderRadius: 20 },
  heroTitleWide: { fontSize: 46, lineHeight: 52, letterSpacing: -1.2 },
  heroDescriptionWide: { maxWidth: 440, fontSize: 17, lineHeight: 26 },
  heroImageFrameWide: { width: "50%" },
  row: {
    justifyContent: "flex-start",
    paddingHorizontal: 8,
  },
  errorText: {
    fontSize: 16,
    textAlign: "center",
  },
  correction: { alignItems: "flex-start", paddingTop: 8, paddingHorizontal: 16 },
  searchAction: { minHeight: 44, justifyContent: "center" },
  alternatives: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  emptyContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    alignItems: "center",
    gap: 12,
  },
  emptyText: {
    fontSize: 16,
    textAlign: "center",
  },
  statePanel: {
    width: "100%",
    maxWidth: 420,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    alignItems: "center",
    gap: 12,
  },
  stateTitle: {
    fontSize: 18,
    fontWeight: "600",
    textAlign: "center",
  },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    fontSize: 14,
    fontWeight: "600",
  },
});

// Stable refs keep the virtualized header from replaying on filter changes or refresh.
function useCatalogIntro() {
  return useMemo(() => {
    function entrance(delay: number, rise: number) {
      let shown = false;
      return (node: View | null) => {
        if (Platform.OS !== "web" || !node || shown) return;
        shown = true;
        if (
          !(node instanceof HTMLElement) ||
          !node.animate ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
        )
          return;
        node.animate(
          [
            { opacity: 0.3, transform: `translateY(${rise}px)` },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 420, delay, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" },
        );
      };
    }
    return {
      cover: entrance(0, 12),
      fallback: entrance(0, 8),
      title: entrance(0, 8),
      search: entrance(55, 8),
      heading: entrance(95, 6),
    };
  }, []);
}
