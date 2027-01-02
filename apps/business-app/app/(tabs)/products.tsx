import { explainError } from "@agestyles/api-client/error-cause";
import { OperationSummary } from "../../components/operation-summary";
import { mediaVariant } from "@agestyles/api-client/media";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CardGrid } from "../../components/card-grid";
import { useResponsive } from "../../hooks/use-responsive";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Icon } from "@agestyles/icons";
import { useBusiness } from "../../context/business-context";
import { hasPermission, OperationList } from "../../components/operation-list";
import {
  Reveal,
  BottomSheet,
  Button,
  Card,
  PillGroup,
  SearchField,
  StatusBadge,
} from "@agestyles/ui-native";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { money } from "../../lib/admin";
import { productStatusLabel } from "../../lib/status-labels";
import { MAX_SELECTION } from "@agestyles/domain/product-selection";
import { ShareProducts } from "../../components/share-products";
import { ProductBatch } from "../../components/product-batch";
import { ProductSheet, STATUS_TONE } from "../../components/product-sheet";
import type { SellerProduct } from "../../lib/product-edit";
import {
  categoryChoices,
  filterProducts,
  isArchived,
  chooseGroup,
  kindChoices,
  NO_FILTERS,
  sheetChoices,
  PRODUCT_SORTS,
  searchProducts,
  shareOption,
  sharePrice,
  sortProducts,
  type Choice,
  type ProductSort,
  type StockFilter,
} from "../../lib/product-list";
import * as Haptics from "expo-haptics";
import { sortVariants } from "../../lib/variant-options";
import { variantSummary, VARIANT_PREVIEW } from "../../lib/product-media";
import { managesStore } from "../../lib/sections";
import {
  addStoreOffers,
  loadOfferIndex,
  withOfferSkus,
  type OfferPrice,
  type StoreOffer,
} from "../../lib/offer-skus";
import { salesByProduct, type ProductSale } from "../../lib/product-discounts";
import { exportCsv } from "../../lib/catalog-csv-store";
import { deliverCsv } from "../../lib/inventory-movements";
import { loadStoreCatalog } from "../../lib/store-catalog";
import { usePlan } from "../../hooks/use-plan";
import { useStockAlert } from "../../hooks/use-stock-alert";

type StatusFilter = "all" | "published" | "proposed" | "draft" | "rejected" | "archived";

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "published", label: "Publicados" },
  { value: "proposed", label: "En revisión" },
  { value: "draft", label: "Borradores" },
  { value: "rejected", label: "Rechazados" },
  { value: "archived", label: "Archivados" },
];

const ANY = "__any__";
/** «Todas» first, and pressing it again is how a filter is removed. */
const pills = (any: string, choices: Choice[]) => [
  { value: ANY, label: any },
  ...choices.map(({ value, label, count }) => ({ value, label: `${label} · ${count}` })),
];

// Touch browsers synthesize a click at the release coordinates. The selection toolbar
// may have moved under the finger since touchstart, outside the original card.
function consumeTouchRelease() {
  const controller = new AbortController();
  const options = { capture: true, passive: false, signal: controller.signal };
  const clear = () => controller.abort();
  document.addEventListener(
    "touchend",
    (event) => {
      if (event.cancelable) event.preventDefault();
      clear();
    },
    options,
  );
  for (const type of ["touchstart", "touchcancel", "mouseup"])
    document.addEventListener(type, clear, options);
  return clear;
}

export default function ProductsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, seller, member } = useBusiness();
  const plan = usePlan();
  const { threshold } = useStockAlert();
  // Búsqueda que llega desde el sidebar: ?q=texto (web-sidebar.tsx).
  const { q, edit, open } = useLocalSearchParams<{ q?: string; edit?: string; open?: string }>();
  const [items, setItems] = useState<SellerProduct[]>([]);
  const [variantStock, setVariantStock] = useState<Map<string, number>>(new Map());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const [prices, setPrices] = useState<Map<string, OfferPrice>>(new Map());
  const [sales, setSales] = useState<Map<string, string>>(new Map());
  const [offers, setOffers] = useState<StoreOffer[]>([]);
  const [sort, setSort] = useState<ProductSort>("new");
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionsOpen, setActionsOpen] = useState(false);
  const [query, setQuery] = useState(q ?? "");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The list as it was when the sheet opened: a change saved there may take a product out of the
  // filter, and the next one must still be the next one.
  const [sequence, setSequence] = useState<string[]>([]);
  // Products chosen to share (AG-227) or to change at once (AG-250), in the order they were
  // marked; null when not choosing.
  const [marked, setMarked] = useState<string[] | null>(null);
  const [purpose, setPurpose] = useState<"share" | "change">("share");
  const [changing, setChanging] = useState(false);
  const [publicPrices, setPublicPrices] = useState(new Map<string, OfferPrice>());
  const [sharing, setSharing] = useState(false);
  const canEdit = hasPermission(member, "products", "edit");
  const canImport = canEdit && plan.has("catalog_import");
  // The file has prices and units, so it needs the right to see them.
  const canExport = hasPermission(member, "offers");
  // AgeStyles prepares it, whatever the plan (AG-223).
  const canBring = managesStore(member);
  // The AI is for the owner and the store's administration; the server checks it again (AG-228).
  const canUsePhotos = canEdit && managesStore(member) && plan.has("ai_studio");
  const { isWideWeb, width } = useResponsive();
  const canManageProducts = hasPermission(member, "products", "manage");

  const latest = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++latest.current;
    if (!seller) return;
    setLoading(true);
    setError("");
    try {
      // Search and status filters operate locally, so include every page of this store.
      const products = new Map<string, SellerProduct>();
      let offset = 0;
      while (true) {
        const page = await request<{ products: SellerProduct[]; count?: number }>(
          `/vendor/products?limit=100&offset=${offset}&fields=id,title,handle,description,status,created_at,metadata,thumbnail,categories.id,categories.name,variants.id,variants.title,variants.sku`,
        );
        if (sequence !== latest.current) return;
        const before = products.size;
        for (const product of page.products) products.set(product.id, product);
        offset += page.products.length;
        if (
          !page.products.length ||
          offset >= (page.count ?? Infinity) ||
          (page.count == null && page.products.length < 100)
        )
          break;
        if (products.size === before) throw new Error("No se pudo avanzar en el catálogo.");
      }
      // Variants have no SKU in production; show the offer SKU instead (AG-29). The same
      // offers give the price used when sharing a product (AG-127).
      const confirmed = new Map<string, OfferPrice>();
      const [index, reduced] = await Promise.all([
        loadOfferIndex(request, seller.id, confirmed).catch(() => {
          confirmed.clear();
          return {
            skus: new Map<string, string>(),
            prices: new Map<string, OfferPrice>(),
            stock: new Map<string, number>(),
            variantStock: new Map<string, number>(),
            unattributed: new Set<string>(),
          };
        }),
        // A role without prices, or a failure, only leaves the list without this label.
        request<{ sales: ProductSale[]; offers?: StoreOffer[] }>(
          "/vendor/agestyles/discounts",
        ).catch(() => ({
          sales: [],
          offers: [],
        })),
      ]);
      const {
        skus,
        prices: offerPrices,
        stock: offerStock,
        variantStock: units,
      } = addStoreOffers(index, reduced.offers);
      if (sequence !== latest.current) return;
      setSales(salesByProduct(reduced.sales));
      setPrices(offerPrices);
      setPublicPrices(confirmed);
      setOffers(reduced.offers ?? []);
      setStock(offerStock);
      setVariantStock(units);
      setItems(
        Array.from(products.values()).map((product) => ({
          ...product,
          variants: withOfferSkus(product.variants, skus),
        })),
      );
    } catch (cause) {
      if (sequence === latest.current)
        setError(explainError(cause, "No se pudo consultar el catálogo de esta tienda."));
    } finally {
      if (sequence === latest.current) setLoading(false);
    }
  }, [request, seller]);

  useEffect(() => {
    setItems([]);
    setExpandedId(null);
    setMarked(null);
    setSharing(false);
    setChanging(false);
    setFilters(NO_FILTERS);
    void load();
    return () => {
      latest.current = latest.current + 1;
    };
  }, [load]);

  // Coming back from another screen (a new product, a price) shows it without pulling to reload.
  const seen = useRef(false);
  const reload = useRef(load);
  useEffect(() => {
    reload.current = load;
  }, [load]);
  // Not when `load` itself changes: the effect above already reads then, and it was asked twice.
  useFocusEffect(
    useCallback(() => {
      if (seen.current) void reload.current();
      seen.current = true;
    }, []),
  );

  // ?edit=<id> (from Análisis) opens that product for editing once the list is loaded, and
  // ?open=<id> (from Inventario) only opens it.
  const [startEditing, setStartEditing] = useState(false);
  useEffect(() => {
    const id = edit || open;
    if (!id || !items.some((product) => product.id === id)) return;
    setSequence(items.map((product) => product.id));
    setOpenId(id);
    setStartEditing(Boolean(edit));
    // Used once: the same link pressed again later opens it again.
    router.setParams({ edit: undefined, open: undefined });
  }, [edit, open, items]);

  // Si el sidebar (u otra pantalla) navega con ?q=, aplica ese texto.
  useEffect(() => {
    setQuery(q ?? "");
  }, [q]);

  const matches = useMemo(
    () =>
      sortProducts(
        searchProducts(filterProducts(items, filters, { stock, prices, sales }), query),
        sort,
        { stock, prices },
      ),
    [items, filters, stock, prices, sales, query, sort],
  );
  const inStatus = useCallback(
    (item: SellerProduct) =>
      (statusFilter === "archived") === isArchived(item) &&
      (["all", "archived"].includes(statusFilter) || item.status?.toLowerCase() === statusFilter),
    [statusFilter],
  );
  const { options, stock: stockChoices } = useMemo(
    () => sheetChoices(items, filters, query, { stock, prices, sales }, inStatus),
    [items, filters, query, stock, prices, sales, inStatus],
  );
  const inArchive = statusFilter === "archived";
  const { categories, kinds } = useMemo(() => {
    const listed = items.filter((item) => isArchived(item) === inArchive);
    const found = categoryChoices(listed);
    const inCategory = filterProducts(
      listed,
      { ...NO_FILTERS, category: filters.category },
      { stock: new Map(), prices: new Map(), sales: new Map() },
    );
    return {
      categories: found.length > 1 ? found : [],
      // With several categories the kinds wait until one is chosen: two rows at once are a lot.
      kinds: found.length > 1 && !filters.category ? [] : kindChoices(inCategory),
    };
  }, [items, filters.category, inArchive]);
  const extraFilters = Number(!!filters.option) + Number(!!filters.stock);
  const filtered = Boolean(query.trim()) || Object.values(filters).some(Boolean);
  const hasFilters = items.length > 1;
  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
    setFilters(NO_FILTERS);
  }
  const visibleItems = useMemo(() => matches.filter(inStatus), [matches, inStatus]);
  const chooseIn = (group: { category: string | null; kind: string | null }) =>
    setFilters(chooseGroup(items, filters, group, { stock, prices, sales }));
  const openItem = items.find((item) => item.id === openId) ?? null;
  const openItems = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return sequence.flatMap((id) => byId.get(id) ?? []);
  }, [items, sequence]);
  const option = useMemo(
    () => shareOption(visibleItems, filters.option, query),
    [visibleItems, filters.option, query],
  );
  const shareable = (item: SellerProduct) => !!sharePrice(item, publicPrices, option?.label);
  const results = useMemo(
    () =>
      visibleItems.flatMap((item) => {
        const price = sharePrice(item, publicPrices, option?.label);
        return price
          ? [
              {
                id: item.id,
                title: item.title,
                price: `${price.from ? "desde " : ""}${money(price.amount, price.currency_code)}`,
              },
            ]
          : [];
      }),
    [visibleItems, publicPrices, option?.label],
  );
  const chosen = marked
    ? marked.flatMap((id) => results.filter((item) => item.id === id))
    : results;
  function mark(id: string) {
    setMarked((current) =>
      !current
        ? current
        : current.includes(id)
          ? current.filter((other) => other !== id)
          : purpose === "change" || current.length < MAX_SELECTION
            ? [...current, id]
            : current,
    );
  }
  function choose(next: "share" | "change", first?: string) {
    setPurpose(next);
    setMarked(first ? [first] : []);
  }
  const release = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => release.current?.(), []);
  function hold(item: SellerProduct) {
    if (marked) {
      if (
        purpose === "share" &&
        (!shareable(item) || (!marked.includes(item.id) && marked.length >= MAX_SELECTION))
      )
        return;
      mark(item.id);
    } else {
      choose(canEdit ? "change" : "share", item.id);
    }
    if (Platform.OS === "web") {
      release.current?.();
      release.current = consumeTouchRelease();
      navigator.vibrate?.(20);
    } else {
      void Haptics.selectionAsync().catch(() => undefined);
    }
  }
  async function exportCatalog() {
    setActionsOpen(false);
    setExporting(true);
    setError("");
    try {
      const catalog = await loadStoreCatalog(request);
      await deliverCsv(
        exportCsv(catalog.products, catalog.offers),
        `catalogo-${new Date().toISOString().slice(0, 10)}.csv`,
      );
    } catch (cause) {
      setError(explainError(cause, "No se pudo exportar el catálogo."));
    } finally {
      setExporting(false);
    }
  }
  const visibleIds = visibleItems.map(({ id }) => id);
  // What can be marked at once: everything in the list, or what can be shared of it, up to its limit.
  const markable =
    purpose === "share" ? results.slice(0, MAX_SELECTION).map(({ id }) => id) : visibleIds;
  const allMarked = markable.length > 0 && markable.every((id) => marked?.includes(id));
  const labelOf = (choices: Choice[], value: string | null) =>
    choices.find((choice) => choice.value === value)?.label;
  const filterSummary = [
    query.trim() && `«${query.trim()}»`,
    labelOf(categories, filters.category),
    labelOf(kinds, filters.kind),
    labelOf(options, filters.option),
    labelOf(stockChoices, filters.stock),
    statusFilter !== "all" && STATUS_FILTERS.find(({ value }) => value === statusFilter)?.label,
  ].filter(Boolean);
  const shareBar = marked ? (
    <View style={styles.shareBar}>
      <Text accessibilityLiveRegion="polite" style={styles.shareCount}>
        {purpose === "share" && marked.length === MAX_SELECTION
          ? `${MAX_SELECTION} marcados, el máximo`
          : marked.length === 1
            ? "1 marcado"
            : `${marked.length} marcados`}
      </Text>
      <Button title="Cancelar" variant="secondary" onPress={() => setMarked(null)} />
      {purpose === "share" ? (
        <Button
          icon="share"
          title="Compartir"
          disabled={!chosen.length}
          onPress={() => setSharing(true)}
        />
      ) : (
        <Button
          icon="edit"
          title="Cambiar"
          disabled={!marked.length}
          onPress={() => setChanging(true)}
        />
      )}
    </View>
  ) : null;

  const windowed = Platform.OS !== "web" || width < 704;
  const tail =
    !canEdit && items.length ? (
      <Text style={styles.readOnlyNote}>
        Tu rol permite consultar productos, pero no enviar cambios.
      </Text>
    ) : null;
  function renderProduct(item: SellerProduct, index: number) {
    const price = prices.get(item.id);
    const left = stock.get(item.id);
    const variants = sortVariants(item.variants ?? []);
    const expanded = expandedId === item.id;
    const summary = variantSummary(variants, variantStock, expanded);
    const reducedLabel = sales.get(item.id);
    const selected = marked?.includes(item.id) ?? false;
    const blocked = Boolean(marked) && purpose === "share" && !shareable(item);
    const card = (
      <Card
        onLongPress={canEdit || shareable(item) ? () => hold(item) : undefined}
        accessibilityHint={
          !marked && (canEdit || shareable(item))
            ? "Mantén pulsado para seleccionar varios productos."
            : undefined
        }
        onPress={() => {
          if (!marked) {
            setSequence(visibleItems.map(({ id }) => id));
            setOpenId(item.id);
          } else if (!blocked) mark(item.id);
        }}
        accessibilityLabel={[
          item.title ?? "Producto",
          summary.replaceAll("×", "disponibles").replaceAll("—", "sin datos"),
          !marked
            ? isArchived(item)
              ? "Archivado"
              : productStatusLabel(item.status)
            : blocked
              ? "no se puede compartir"
              : selected
                ? "marcado"
                : "sin marcar",
          reducedLabel,
        ]
          .filter(Boolean)
          .join(", ")}
        style={[
          selected && {
            borderColor: theme.action,
            backgroundColor: theme.selectedSurface,
          },
          blocked && { opacity: 0.5 },
        ]}
      >
        <View style={styles.cardRow}>
          <View style={styles.thumb}>
            {item.thumbnail ? (
              <Image
                source={{ uri: mediaVariant(item.thumbnail, 400) }}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
                resizeMethod="resize"
                fadeDuration={0}
                accessibilityIgnoresInvertColors
              />
            ) : (
              <Icon name="package" size={22} color={theme.muted} />
            )}
          </View>
          <View style={styles.cardText}>
            <Text style={styles.cardTitle} numberOfLines={2}>
              {item.title ?? "Producto sin título"}
            </Text>
            <Text style={styles.cardDetail}>{summary}</Text>
            {!marked && variants.length > VARIANT_PREVIEW ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                hitSlop={4}
                onPress={(event) => {
                  event.stopPropagation();
                  setExpandedId(expanded ? null : item.id);
                }}
              >
                <Text style={styles.variantToggle}>
                  {expanded ? "Ver menos" : "Ver todas las variantes"}
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.cardFacts}>
              {price ? (
                <Text style={styles.cardPrice}>
                  {price.from ? "Desde " : ""}
                  {money(price.amount, price.currency_code)}
                </Text>
              ) : (
                <Text style={[styles.cardDetail, { color: theme.warning }]}>Sin precio</Text>
              )}
              {left == null ? null : (
                <Text
                  style={[
                    styles.cardDetail,
                    left <= threshold && { color: left ? theme.warning : theme.error },
                  ]}
                >
                  {left === 0 ? "Agotado" : left === 1 ? "Queda 1" : `Quedan ${left}`}
                </Text>
              )}
            </View>
            <View style={styles.badges}>
              <StatusBadge
                label={isArchived(item) ? "Archivado" : productStatusLabel(item.status)}
                tone={
                  isArchived(item)
                    ? "neutral"
                    : (STATUS_TONE[(item.status ?? "").toLowerCase()] ?? "neutral")
                }
              />
              {reducedLabel ? <StatusBadge label={reducedLabel} tone="warning" icon="tag" /> : null}
            </View>
          </View>
          {marked ? (
            <View style={[styles.mark, selected && styles.markOn]}>
              {selected ? <Icon name="check" size={16} color={theme.onAction} /> : null}
            </View>
          ) : (
            <Icon name="chevronRight" size={20} color={theme.muted} />
          )}
        </View>
      </Card>
    );

    return windowed ? (
      <View style={{ paddingBottom: 12 }}>{card}</View>
    ) : (
      <Reveal key={item.id} id={`product-${item.id}`} index={index}>
        {card}
      </Reveal>
    );
  }
  return (
    <>
      <OperationList
        rows={windowed ? { data: visibleItems, render: renderProduct, tail } : undefined}
        title="Productos"
        subtitle={
          canEdit
            ? managesStore(member) && canManageProducts
              ? "Crea, corrige y publica los productos de tu tienda."
              : "Consulta el catálogo y envía cambios para revisión."
            : "Consulta el catálogo disponible para tu rol."
        }
        loading={loading}
        error={error && !openItem ? error : ""}
        scope={!items.length && seller ? "Tienda · " + seller.name : undefined}
        empty="Esta tienda aún no tiene productos visibles."
        isEmpty={!items.length}
        onRefresh={() => void load()}
        // On phones «Nuevo producto» stays at the bottom, above the tab bar, always within reach.
        footer={
          shareBar ? (
            shareBar
          ) : canEdit ? (
            <Button
              icon="plus"
              title="Nuevo producto"
              onPress={() => router.push("/product-new")}
            />
          ) : undefined
        }
      >
        {items.length ? (
          <OperationSummary
            store={seller?.name}
            scope={filtered ? "Resultados" : "Productos cargados"}
            states={matches.map((item) =>
              isArchived(item) ? "archived" : item.status?.toLowerCase(),
            )}
            apart="archived"
            options={STATUS_FILTERS}
            value={statusFilter}
            onChange={(next) => {
              setStatusFilter(next);
              // The groups of one list may not exist in the other, and nothing would show why.
              if ((next === "archived") !== inArchive)
                setFilters({ ...filters, category: null, kind: null });
            }}
          />
        ) : null}
        {canEdit && isWideWeb && !items.length ? (
          // Nothing to search yet: every way of starting, in sight.
          <View style={styles.actionsWide}>
            <Button
              icon="plus"
              title="Nuevo producto"
              onPress={() => router.push("/product-new")}
              style={styles.importButton}
            />
            {canUsePhotos ? (
              <Button
                icon="scan"
                variant="secondary"
                title="Productos desde fotos"
                onPress={() => router.push("/product-photos")}
                style={styles.importButton}
              />
            ) : null}
            {canImport ? (
              <Button
                icon="list"
                variant="secondary"
                title="Importar o corregir catálogo por CSV"
                onPress={() => router.push("/catalog-import")}
                style={styles.importButton}
              />
            ) : null}
            {canBring ? (
              <Button
                icon="send"
                variant="secondary"
                title="Trae tu catálogo"
                onPress={() => router.push("/catalog-request")}
                style={styles.importButton}
              />
            ) : null}
          </View>
        ) : null}
        {items.length || ((canImport || canBring || canUsePhotos) && !isWideWeb) ? (
          <View style={styles.toolbar}>
            <View style={styles.searchRow}>
              {items.length ? (
                <View style={styles.searchInput}>
                  <SearchField
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Nombre, talla, color o SKU"
                  />
                </View>
              ) : null}
              {hasFilters ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    extraFilters ? `Filtros y orden, ${extraFilters} en uso` : "Filtros y orden"
                  }
                  accessibilityState={{ expanded: filtersOpen }}
                  onPress={() => setFiltersOpen(true)}
                  style={[styles.actionMenu, extraFilters > 0 && { borderColor: theme.action }]}
                >
                  <Icon name="sliders" size={20} color={theme.action} />
                  {extraFilters ? <Text style={styles.actionLabel}>{extraFilters}</Text> : null}
                </Pressable>
              ) : null}
              {canImport || canBring || canUsePhotos || (canExport && items.length > 0) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Acciones del catálogo"
                  accessibilityState={{ expanded: actionsOpen }}
                  onPress={() => setActionsOpen(true)}
                  style={styles.actionMenu}
                >
                  <Icon name="more" size={22} color={theme.action} />
                  {isWideWeb || !items.length ? (
                    <Text style={styles.actionLabel}>
                      {exporting
                        ? "Exportando…"
                        : isWideWeb
                          ? "Más acciones"
                          : "Acciones del catálogo"}
                    </Text>
                  ) : null}
                </Pressable>
              ) : null}
              {canEdit && isWideWeb && items.length ? (
                <Button
                  icon="plus"
                  title="Nuevo producto"
                  onPress={() => router.push("/product-new")}
                />
              ) : null}
            </View>
            {categories.length ? (
              <PillGroup
                accessibilityLabel="Categoría"
                value={filters.category ?? ANY}
                onChange={(value) =>
                  chooseIn({ category: value === ANY ? null : value, kind: null })
                }
                options={pills("Todas", categories)}
              />
            ) : null}
            {kinds.length ? (
              <PillGroup
                accessibilityLabel="Tipo de producto"
                value={filters.kind ?? ANY}
                onChange={(value) =>
                  chooseIn({ category: filters.category, kind: value === ANY ? null : value })
                }
                options={pills("Todos los tipos", kinds)}
              />
            ) : null}
          </View>
        ) : null}
        <BottomSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title="Filtros y orden"
          footer={
            <Button
              title={
                visibleItems.length === 1
                  ? "Ver 1 producto"
                  : `Ver ${visibleItems.length} productos`
              }
              onPress={() => setFiltersOpen(false)}
              style={styles.grow}
            />
          }
        >
          <View style={styles.filterGroup}>
            <Text style={styles.filterTitle}>Ordenar</Text>
            <PillGroup
              wrap
              accessibilityLabel="Ordenar"
              value={sort}
              onChange={setSort}
              options={PRODUCT_SORTS}
            />
          </View>
          {stockChoices.length ? (
            <View style={styles.filterGroup}>
              <Text style={styles.filterTitle}>Existencias y precio</Text>
              <PillGroup
                wrap
                accessibilityLabel="Existencias y precio"
                value={filters.stock ?? ANY}
                onChange={(value) =>
                  setFilters({ ...filters, stock: value === ANY ? null : (value as StockFilter) })
                }
                options={pills("Todos", stockChoices)}
              />
            </View>
          ) : null}
          {options.length ? (
            <View style={styles.filterGroup}>
              <Text style={styles.filterTitle}>Talla o color</Text>
              <PillGroup
                wrap
                accessibilityLabel="Talla o color"
                value={filters.option ?? ANY}
                onChange={(value) =>
                  setFilters({ ...filters, option: value === ANY ? null : value })
                }
                options={pills("Todos", options)}
              />
            </View>
          ) : null}
          {extraFilters ? (
            <Button
              title="Quitar estos filtros"
              variant="secondary"
              onPress={() => setFilters({ ...filters, option: null, stock: null })}
            />
          ) : null}
        </BottomSheet>
        {canImport || canBring || canUsePhotos || canExport ? (
          <BottomSheet
            visible={actionsOpen}
            onClose={() => setActionsOpen(false)}
            title="Acciones del catálogo"
          >
            {canUsePhotos ? (
              <Button
                icon="scan"
                variant="secondary"
                title="Productos desde fotos"
                onPress={() => {
                  setActionsOpen(false);
                  router.push("/product-photos");
                }}
              />
            ) : null}
            {canImport ? (
              <Button
                icon="list"
                variant="secondary"
                title="Importar o corregir catálogo por CSV"
                onPress={() => {
                  setActionsOpen(false);
                  router.push("/catalog-import");
                }}
              />
            ) : null}
            {canBring ? (
              <Button
                icon="send"
                variant="secondary"
                title="Trae tu catálogo"
                onPress={() => {
                  setActionsOpen(false);
                  router.push("/catalog-request");
                }}
              />
            ) : null}
            {canExport && items.length ? (
              <Button
                icon="arrowDown"
                variant="secondary"
                title="Exportar catálogo"
                loading={exporting}
                onPress={() => void exportCatalog()}
              />
            ) : null}
          </BottomSheet>
        ) : null}
        {filtered && !marked && visibleItems.length > 0 && !results.length ? (
          <Text style={styles.readOnlyNote}>
            No hay productos publicados con precio y existencias confirmadas para estos filtros.
          </Text>
        ) : null}
        {marked ? null : (
          <View style={styles.entries}>
            {filtered && results.length ? (
              <Button
                icon="share"
                title={
                  results.length === 1
                    ? "Compartir el resultado"
                    : `Compartir los ${results.length} resultados`
                }
                onPress={() => setSharing(true)}
              />
            ) : null}
            {results.length ? (
              <Button
                icon="check"
                variant="secondary"
                title="Elegir y compartir"
                onPress={() => choose("share")}
              />
            ) : null}
            {canEdit && items.length > 1 ? (
              <Button
                icon="edit"
                variant="secondary"
                title="Cambiar varios a la vez"
                onPress={() => choose("change")}
              />
            ) : null}
          </View>
        )}
        {marked ? (
          <View style={styles.toolbar}>
            <Text style={styles.readOnlyNote}>
              {purpose === "share"
                ? "Marca los productos que quieres compartir. Solo se incluyen los publicados con precio y existencias para los filtros actuales."
                : "Marca los productos para cambiarles el precio, la categoría o su estado."}
            </Text>
            {purpose === "change" &&
            marked.length > 0 &&
            marked.length <= MAX_SELECTION &&
            chosen.length === marked.length ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setSharing(true)}
                style={styles.shareEntry}
              >
                <Icon name="share" size={18} color={theme.action} />
                <Text style={styles.actionLabel}>Compartir selección</Text>
              </Pressable>
            ) : null}
            {filterSummary.length ? (
              <View style={styles.summary}>
                <Icon name="sliders" size={17} color={theme.action} />
                <Text style={styles.summaryText}>
                  Filtros: {filterSummary.join(" · ")} ({visibleItems.length})
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={clearFilters}
                  style={styles.summaryAction}
                >
                  <Text style={styles.actionLabel}>Quitar</Text>
                </Pressable>
              </View>
            ) : null}
            {markable.length ? (
              <View style={styles.entries}>
                <Button
                  icon={allMarked ? "close" : "check"}
                  variant="secondary"
                  title={
                    allMarked
                      ? "Quitar todas las marcas"
                      : purpose === "share" && results.length > MAX_SELECTION
                        ? `Marcar los ${MAX_SELECTION} primeros`
                        : `Marcar todos (${markable.length})`
                  }
                  onPress={() =>
                    setMarked(
                      allMarked
                        ? marked.filter((id) => !markable.includes(id))
                        : purpose === "share"
                          ? [...new Set([...marked, ...markable])].slice(0, MAX_SELECTION)
                          : [...new Set([...marked, ...markable])],
                    )
                  }
                />
              </View>
            ) : null}
            {isWideWeb ? shareBar : null}
          </View>
        ) : null}
        {items.length && !visibleItems.length ? (
          <View style={styles.toolbar}>
            <Text style={styles.readOnlyNote}>
              Ningún producto coincide con la búsqueda y los filtros.
            </Text>
            <Button title="Limpiar búsqueda y filtros" variant="secondary" onPress={clearFilters} />
          </View>
        ) : null}
        {!windowed && visibleItems.length ? (
          <CardGrid minColumnWidth={330}>{visibleItems.map(renderProduct)}</CardGrid>
        ) : null}
        {!windowed && tail}
      </OperationList>
      {sharing && chosen.length ? (
        <ShareProducts option={option} products={chosen} onClose={() => setSharing(false)} />
      ) : null}
      {changing && marked ? (
        <ProductBatch
          canEditCatalog={canManageProducts}
          products={items
            .filter(({ id }) => marked.includes(id))
            .map((item) => ({ ...item, archived: isArchived(item) }))}
          offers={offers}
          onSale={new Set(sales.keys())}
          canSell={hasPermission(member, "offers", "edit")}
          canManage={canManageProducts && managesStore(member)}
          onClose={() => {
            setChanging(false);
            setMarked(null);
          }}
          onApplied={() => void load()}
        />
      ) : null}
      {openItem ? (
        <ProductSheet
          items={openItems}
          openId={openItem.id}
          key={openItem.id}
          prices={prices}
          canEdit={canEdit}
          canManage={canManageProducts}
          canStock={hasPermission(member, "inventory_items", "edit")}
          photoLimit={plan.access?.limits.images_per_product}
          startEditing={startEditing}
          onClose={() => {
            setOpenId(null);
            setStartEditing(false);
          }}
          onApplied={() => void load()}
        />
      ) : null}
    </>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    toolbar: { gap: 10, marginBottom: 14 },
    searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    filterGroup: { gap: 8 },
    filterTitle: { color: theme.text, fontSize: 15, fontWeight: "700" },
    grow: { flex: 1 },
    searchInput: { flex: 1, minWidth: 0 },
    actionMenu: {
      minWidth: 48,
      minHeight: 48,
      paddingHorizontal: 10,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    actionLabel: { color: theme.action, fontSize: 14 },
    actionsWide: {
      marginBottom: 12,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 12,
      alignItems: "flex-start",
    },
    shareEntry: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 8,
    },
    entries: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
    summary: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    summaryText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20, paddingVertical: 10 },
    summaryAction: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
    shareBar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
    shareCount: { color: theme.text, fontSize: 14, fontWeight: "600", flexGrow: 1 },
    mark: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      borderColor: theme.muted,
      alignItems: "center",
      justifyContent: "center",
    },
    markOn: { borderColor: theme.action, backgroundColor: theme.action },

    cardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    thumb: {
      width: 72,
      height: 88,
      borderRadius: 10,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.background,
    },
    cardText: { flex: 1, gap: 4, alignItems: "flex-start" },
    cardTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    cardFacts: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 10 },
    cardPrice: { color: theme.text, fontSize: 15, fontWeight: "700" },
    variantToggle: { color: theme.action, fontSize: 13, fontWeight: "600", paddingVertical: 6 },
    cardDetail: { color: theme.muted, fontSize: 13 },
    importButton: { marginBottom: 14 },
    readOnlyNote: { color: theme.muted, fontSize: 13, lineHeight: 19, marginTop: 10 },
  });
