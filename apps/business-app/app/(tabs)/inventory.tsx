import { explainError } from "@agestyles/api-client/error-cause";
import { FirstEntry } from "../../components/first-entry";
import { OperationSummary } from "../../components/operation-summary";
import { ManagementPanel, ResponsiveManagementList } from "../../components/management-list";
import { useNotice } from "../../hooks/use-notice";
import { Button, ChipRow, PillGroup, PopWhen, Reveal, SearchField } from "@agestyles/ui-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { Icon } from "@agestyles/icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section, hasPermission } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { variantLabel } from "../../lib/variants";
import { useStockAlert } from "../../hooks/use-stock-alert";
import { useAttempt } from "../../hooks/use-attempt";
import { isNetworkError } from "../../lib/network";
import { fetchAll } from "../../lib/pages";
import { freeUnits } from "../../lib/stock-edit";
import {
  movementQuery,
  type InventoryMovement,
  MOVEMENT_PATH,
  MOVEMENT_TYPE_OPTIONS,
  movementErrorMessage,
  type MovementType,
} from "../../lib/inventory-movements";

import { InventoryInsights } from "../../components/inventory-insights";
import {
  catalogIndex,
  levelFact,
  admits,
  dimensions,
  inventoryFacetChoices,
  inventorySearch,
  type Dimension,
  type CatalogProduct,
  type InventoryItem,
  type Filters,
  type Level,
} from "../../lib/inventory-analysis";
import type { StoreOffer } from "../../lib/offer-skus";
import {
  inventoryPricePolicy,
  priceSourceFor,
  verifiedPriceOffers,
  type PriceRead,
} from "../../lib/inventory-price-source";

type ItemName = ReturnType<ReturnType<typeof catalogIndex>>["name"];
const fullName = (name?: ItemName) =>
  name?.product ? [name.product, name.variant].filter(Boolean).join(" · ") : "";

/** Rows drawn at once: a store can have hundreds, and each one has its own buttons. */
const PAGE = 40;
const quickDimensions = ["category", "size", "warehouse", "kind", "brand", "color"] as const;
type QuickDimension = (typeof quickDimensions)[number];
const stockLabels = {
  all: "Todos",
  empty: "Sin stock",
  low: "1–2 uds.",
  available: "Más de 2",
  unknown: "Sin datos",
} as const;

function stockState(level: Level) {
  const n = freeUnits(level);
  return n == null ? "unknown" : n <= 0 ? "empty" : n <= 2 ? "low" : "available";
}

export default function InventoryScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, seller, member } = useBusiness();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [offers, setOffers] = useState<StoreOffer[]>([]);
  const [warning, setWarning] = useState("");
  const [analysis, setAnalysis] = useState(false);
  const [filters, setFilters] = useState<Filters>({});
  const [activity, setActivity] = useState("");
  const [moved, setMoved] = useState<Set<string>>();
  const generation = useRef(0);
  const canPrice = hasPermission(member, "offers");
  const seesProducts = hasPermission(member, "products");
  const priceScope = JSON.stringify([
    seller?.id,
    member?.id,
    member?.member?.id,
    canPrice,
    seesProducts,
  ]);
  const [priceRead, setPriceRead] = useState<PriceRead | null>(null);
  const [inventoryScope, setInventoryScope] = useState("");
  const priceSource = priceSourceFor(canPrice, priceScope, priceRead);
  const pricePolicy = useMemo(
    () => inventoryPricePolicy(priceSource, filters),
    [priceSource, filters],
  );
  const identify = useMemo(
    () =>
      catalogIndex(
        catalog,
        pricePolicy.prices ? offers : offers.map((o) => ({ ...o, price: null })),
      ),
    [catalog, offers, pricePolicy.prices],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  /** With a single one, naming it in every row says nothing. */
  const [severalPlaces, setSeveralPlaces] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [saving, setSaving] = useState("");
  const attempt = useAttempt();
  const { threshold } = useStockAlert();
  const [notice, setNotice] = useNotice();
  const [open, setOpen] = useState("");
  /** The movement that puts back what the last one changed. */
  const [undo, setUndo] = useState<{
    item: InventoryItem;
    level: Level;
    movement: { type: MovementType; quantity: number; reason?: string };
  } | null>(null);
  const [detailKey, setDetailKey] = useState("");
  const [stock, setStock] = useState<"all" | "low" | "empty" | "available" | "unknown">("all");
  const [query, setQuery] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickDimension, setQuickDimension] = useState<QuickDimension>("category");
  const [type, setType] = useState<MovementType>("alta");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const editable = hasPermission(member, "inventory_items", "edit");
  // «3 artículos agotados» opens it already filtered (AG-249).
  const { stock: asked } = useLocalSearchParams<{ stock?: string }>();

  useEffect(() => {
    setOpen("");
    setDetailKey("");
    setItems([]);
    setStock(asked === "empty" || asked === "low" ? asked : "all");
    setCatalog([]);
    setOffers([]);
    setPriceRead(null);
    setInventoryScope("");
    setQuery("");
    setFilters({});
    setQuickOpen(false);
    setQuickDimension("category");
    setShown(PAGE);
    setAnalysis(false);
    setUndo(null);
  }, [priceScope, asked]);

  const load = useCallback(async () => {
    if (!seller) return;
    const rev = ++generation.current;
    setLoading(true);
    setPriceRead({ scope: priceScope, source: canPrice ? "pending" : "not-authorized" });
    setError("");
    setActivity("");
    setMoved(undefined);
    setFilters((f) => ({ ...f, activity: undefined }));
    try {
      const [inventory, products, prices, places] = await Promise.all([
        fetchAll<InventoryItem>(
          request,
          "/vendor/inventory-items?fields=id,title,sku,variants.id,variants.title,variants.sku,variants.product.id,variants.product.title,variants.product.thumbnail,location_levels.id,location_levels.location_id,location_levels.stocked_quantity,location_levels.reserved_quantity",
          "inventory_items",
        ),
        seesProducts
          ? fetchAll<CatalogProduct>(
              request,
              "/vendor/products?fields=id,title,status,thumbnail,categories.name,variants.id,variants.title,variants.sku,product_attribute_values.id,product_attribute_values.name,product_attribute_values.attribute.id,product_attribute_values.attribute.name",
              "products",
            ).catch(() => null)
          : null,
        canPrice
          ? request<{ offers: StoreOffer[] }>("/vendor/agestyles/discounts").catch(() => null)
          : null,
        // The levels come without the name of their warehouse (AG-304).
        request<{ stock_locations?: { id: string; name?: string | null }[] }>(
          "/vendor/stock-locations?limit=50&fields=id,name",
        ).catch(() => null),
      ]);
      if (rev !== generation.current) return;

      const catalogRows = products?.rows ?? [];
      const verified = canPrice ? verifiedPriceOffers(prices) : null;
      const priceRows = verified ?? [];
      // Preserve the public name of an offer-only item for roles without catalog or price access.
      if (
        inventory.rows.some((i) => i.sku && !i.variants?.some((v) => v.product?.title)) &&
        (!products || !verified)
      ) {
        try {
          const { regions } = await request<{ regions: { id: string }[] }>("/store/regions");
          const publicOffers = await fetchAll<{
            id: string;
            sku: string;
            product_id: string;
            product?: CatalogProduct;
            product_variant?: { id: string; title: string };
          }>(
            request,
            `/store/offers?region_id=${regions[0]?.id ?? ""}&seller_id=${seller.id}&fields=id,sku,product_id,product.title,product.thumbnail,product_variant.id,product_variant.title`,
            "offers",
          );
          const known = new Map(catalogRows.map((p) => [p.id, p]));
          const skus = new Set(priceRows.map((o) => o.sku));
          const knownVariants = new Set(priceRows.map((o) => o.variant_id));
          for (const o of publicOffers.rows) {
            if (!o.sku || !o.product?.title) continue;
            if (!known.has(o.product_id)) {
              const product = { ...o.product, id: o.product_id, variants: [] };
              known.set(o.product_id, product);
              catalogRows.push(product);
            }
            const v = o.product_variant;
            if (v && !known.get(o.product_id)?.variants?.some((variant) => variant.id === v.id))
              known.get(o.product_id)?.variants?.push(v);
            // Public identity must never replace a verified private price for the same variant.
            const variantId = v?.id ?? o.id;
            if (!skus.has(o.sku) && !knownVariants.has(variantId)) {
              priceRows.push({
                sku: o.sku,
                variant_id: variantId,
                product_id: o.product_id,
                price: null,
                currency_code: "usd",
                available: null,
              });
            }
          }
        } catch {
          /* The inventory can still be managed by SKU. */
        }
      }
      if (rev !== generation.current) return;
      const names = new Map((places?.stock_locations ?? []).map(({ id, name }) => [id, name]));
      const used = new Set(
        inventory.rows.flatMap((item) =>
          (item.location_levels ?? []).flatMap(({ location_id }) => location_id ?? []),
        ),
      );
      setSeveralPlaces(new Set([...names.keys(), ...used]).size > 1);
      setItems(
        inventory.rows.map((item) => ({
          ...item,
          location_levels: item.location_levels?.map((level) => ({
            ...level,
            location: { name: names.get(level.location_id ?? "") || undefined },
          })),
        })),
      );
      setTruncated(!inventory.complete);
      setCatalog(catalogRows);
      setOffers(priceRows);
      setInventoryScope(priceScope);
      setPriceRead({
        scope: priceScope,
        source: !canPrice ? "not-authorized" : verified ? "verified" : "unavailable",
      });
      setWarning(
        [seesProducts && !products?.complete ? "Catálogo incompleto. Pueden faltar atributos." : ""]
          .filter(Boolean)
          .join(" "),
      );
    } catch (cause) {
      if (rev === generation.current) {
        setPriceRead({ scope: priceScope, source: canPrice ? "unavailable" : "not-authorized" });
        setTruncated(true);
        setError(explainError(cause, "No se pudo consultar el inventario de esta tienda."));
      }
    } finally {
      if (rev === generation.current) setLoading(false);
    }
  }, [request, seller, canPrice, seesProducts, priceScope]);
  useEffect(() => {
    const invalidate = () => {
      generation.current++;
    };
    void load();
    return invalidate;
  }, [load, asked]);
  async function loadActivity() {
    const rev = generation.current;
    setActivity("loading");
    try {
      const result = await fetchAll<InventoryMovement>(
        request,
        MOVEMENT_PATH + movementQuery({ period: "30", asOf: Date.now() }),
        "inventory_movements",
        { max: 5000 },
      );
      if (rev !== generation.current) return;
      if (!result.complete) throw new Error();
      setMoved(new Set(result.rows.map((m) => m.inventory_item_id + "-" + m.location_id)));
      setActivity("ready");
    } catch {
      if (rev === generation.current) setActivity("error");
    }
  }
  function clear() {
    setFilters({});
    setQuery("");
    setStock("all");
    setShown(PAGE);
  }
  async function record(
    item: InventoryItem,
    level: Level,
    movement: { type: MovementType; quantity: number; reason?: string },
  ) {
    if (!editable || !level.location_id) return false;
    const key = `${item.id}-${level.location_id}`;
    setSaving(key);
    setNotice("");
    setUndo(null);
    setError("");
    try {
      await request(
        MOVEMENT_PATH,
        "POST",
        attempt.mark({ inventory_item_id: item.id, location_id: level.location_id, ...movement }),
      );
      attempt.done();
      setNotice(
        `Movimiento registrado: ${fullName(identify(item).name) || variantLabel(item.title) || identify(item).sku || "artículo"}.`,
      );
      setUndo(
        movement.type !== "ajuste"
          ? {
              item,
              level,
              movement: {
                type: movement.type === "alta" ? "baja" : "alta",
                quantity: movement.quantity,
                reason: "Deshacer el movimiento anterior",
              },
            }
          : null,
      );
      await load();
      return true;
    } catch (cause) {
      setError(
        isNetworkError(cause)
          ? "No sabemos si el movimiento quedó registrado. Cuando vuelva la conexión, repítelo igual: no se contará dos veces."
          : movementErrorMessage(cause, "No se pudo registrar el movimiento."),
      );
      return false;
    } finally {
      setSaving("");
    }
  }

  function openProduct(name: NonNullable<ItemName>) {
    setDetailKey("");
    router.push({ pathname: "/(tabs)/products", params: { q: name.product, open: name.id } });
  }

  function toggle(key: string) {
    setOpen((current) => (current === key ? "" : key));
    setType("alta");
    setQuantity("");
    setReason("");
  }

  async function submit(item: InventoryItem, level: Level) {
    if (saving) return;
    const value = Number(quantity);
    if (!Number.isInteger(value) || value < 0 || (type !== "ajuste" && value === 0)) {
      setError(
        type === "ajuste"
          ? "Escribe el stock contado con un número entero."
          : "Escribe una cantidad entera mayor que cero.",
      );
      return;
    }
    if (type === "ajuste" && reason.trim().length < 3) {
      setError("El ajuste necesita un motivo.");
      return;
    }
    const done = await record(item, level, {
      type,
      quantity: value,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
    if (done) setOpen("");
  }

  const rows = useMemo(
    () =>
      (inventoryScope === priceScope ? items : []).flatMap((item) => {
        const { name, fields, sku } = identify(item);
        return (item.location_levels?.length ? item.location_levels : [{} as Level]).map(
          (level, index) => {
            const key = item.id + "-" + (level.location_id ?? index);
            return {
              key,
              item,
              level,
              sku,
              title: fullName(name) || variantLabel(item.title) || sku || "Artículo",
              name,
              fact: levelFact(fields, level, moved?.has(key)),
            };
          },
        );
      }),
    [items, identify, moved, inventoryScope, priceScope],
  );
  const queryMatches = useMemo(() => rows.filter(inventorySearch(query)), [rows, query]);
  const matches = useMemo(
    () => queryMatches.filter(({ fact }) => admits(fact, pricePolicy.effectiveFilters)),
    [queryMatches, pricePolicy.effectiveFilters],
  );
  /** Amber only for what the store wants to be warned of: a single piece is normal in most. */
  const isShort = (level: Level) => {
    const units = freeUnits(level);
    return units != null && units > 0 && units <= threshold;
  };
  const visible = useMemo(
    () => matches.filter((row) => stock === "all" || stockState(row.level) === stock),
    [matches, stock],
  );
  const quickChoices = useMemo(
    () =>
      quickOpen
        ? inventoryFacetChoices(
            queryMatches.filter((row) => stock === "all" || stockState(row.level) === stock),
            pricePolicy.effectiveFilters,
            quickDimension,
          )
        : [],
    [quickOpen, queryMatches, pricePolicy.effectiveFilters, stock, quickDimension],
  );
  const activeDimensions = (Object.keys(dimensions) as Dimension[]).filter((key) => filters[key]);
  const activeCount =
    activeDimensions.length + Number(Boolean(filters.min || filters.max)) + Number(stock !== "all");
  const filtered = Boolean(query.trim()) || activeCount > 0;
  const changeFilters = (next: Filters) => {
    setFilters(next);
    setShown(PAGE);
  };
  const changeStock = (next: typeof stock) => {
    setStock(next);
    setShown(PAGE);
  };
  // One card per product with its sizes inside, in the order they come (AG-210).
  const products = [
    ...visible
      .reduce((groups, row) => {
        const id = row.name?.id || row.key;
        return groups.set(id, [...(groups.get(id) ?? []), row]);
      }, new Map<string, typeof visible>())
      .values(),
  ];
  const drawn = products.slice(0, shown);
  const selected = rows.find(({ key }) => key === detailKey);

  function renderQuantity(level: Level) {
    const state = stockState(level);
    return (
      <Text
        style={[
          styles.quantity,
          state === "empty" && { backgroundColor: theme.errorSoft, color: theme.error },
          isShort(level) && { backgroundColor: theme.warningSoft, color: theme.warning },
        ]}
      >
        {freeUnits(level) ?? "—"}
      </Text>
    );
  }
  function renderProduct(group: typeof rows) {
    const [first] = group;
    // A product of its own with no other size: the row already says everything.
    if (!first.name?.product || (group.length === 1 && !first.name.variant))
      return renderLevel(first);
    const total = group.reduce((sum, { level }) => sum + (freeUnits(level) ?? 0), 0);
    return (
      <View key={first.name.id} style={styles.itemBlock}>
        <View style={styles.productHeading}>
          <Photo url={first.name.thumbnail} />
          {seesProducts ? (
            <Pressable
              onPress={() => openProduct(first.name!)}
              accessibilityRole="link"
              accessibilityLabel={`Ver el producto ${first.name.product}`}
              style={styles.productLink}
            >
              <Text style={styles.productTitle}>{first.name.product}</Text>
              <Icon name="chevronRight" size={18} color={theme.muted} />
            </Pressable>
          ) : (
            <Text accessibilityRole="header" style={[styles.productTitle, { flex: 1 }]}>
              {first.name.product}
            </Text>
          )}
          <Text style={styles.itemSub}>
            {group.every((r) => r.fact.physical === null)
              ? "Sin datos"
              : total === 1
                ? "1 unidad"
                : `${total} unidades`}
          </Text>
        </View>
        {group.map((row) => renderLevel({ ...row, title: row.name?.variant ?? "Única" }, true))}
      </View>
    );
  }
  function renderLevel(
    { item, level, key, title, name, sku }: (typeof rows)[number],
    inside = false,
  ) {
    const busy = saving === key;
    const help = MOVEMENT_TYPE_OPTIONS.find((option) => option.value === type)?.help;
    return (
      <Reveal key={key} id={`stock-${key}`} style={inside ? undefined : styles.itemBlock}>
        <View style={styles.itemRow}>
          <View style={styles.itemTop}>
            {inside ? null : <Photo url={name?.thumbnail} />}
            <View style={styles.itemDetails}>
              <Text style={[styles.itemTitle, inside && styles.variantTitle]}>{title}</Text>
              <Text style={styles.itemSub}>
                {sku ? `SKU ${sku}` : "Sin SKU"}
                {severalPlaces && level.location?.name
                  ? ` · ${level.location.name}`
                  : !level.location_id
                    ? " · Sin existencias registradas"
                    : ""}
              </Text>
              {level.reserved_quantity ? (
                <Text style={styles.itemSub}>
                  {level.reserved_quantity === 1
                    ? "1 más reservada en pedidos"
                    : `${level.reserved_quantity} más reservadas en pedidos`}
                </Text>
              ) : null}
            </View>
            <PopWhen active count={freeUnits(level) ?? 0}>
              {renderQuantity(level)}
            </PopWhen>
          </View>
          <View style={styles.itemBottom}>
            <Pressable
              onPress={() => {
                setDetailKey("");
                router.push({
                  pathname: "/movements",
                  params: {
                    inventory_item_id: item.id,
                    title: fullName(identify(item).name) || title,
                    ...(seesProducts && name ? { product_id: name.id, product: name.product } : {}),
                  },
                });
              }}
              accessibilityRole="link"
              accessibilityLabel={`Historial de ${fullName(identify(item).name) || title}`}
              style={styles.inlineLink}
            >
              <Text style={styles.linkText}>Historial</Text>
            </Pressable>
            {seesProducts && !inside && name ? (
              <Pressable
                onPress={() => openProduct(name)}
                accessibilityRole="link"
                accessibilityLabel={`Ver el producto ${name.product}`}
                style={styles.inlineLink}
              >
                <Text style={styles.linkText}>Ver producto</Text>
              </Pressable>
            ) : null}
            {editable && level.location_id ? (
              <View style={styles.adjusters}>
                <Pressable
                  onPress={() => void record(item, level, { type: "baja", quantity: 1 })}
                  disabled={busy || !freeUnits(level)}
                  accessibilityRole="button"
                  accessibilityLabel={`Registrar baja de una unidad de ${fullName(identify(item).name) || title}`}
                  style={[styles.adjustButton, busy && styles.disabled]}
                >
                  <Icon name="minus" size={20} color={theme.action} />
                </Pressable>
                <Pressable
                  onPress={() => void record(item, level, { type: "alta", quantity: 1 })}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Registrar alta de una unidad de ${fullName(identify(item).name) || title}`}
                  style={[styles.adjustButton, busy && styles.disabled]}
                >
                  <Icon name="plus" size={20} color={theme.action} />
                </Pressable>
                <Pressable
                  onPress={() => toggle(key)}
                  accessibilityRole="button"
                  accessibilityLabel="Registrar otro movimiento"
                  accessibilityState={{ expanded: open === key }}
                  style={styles.adjustButton}
                >
                  <Icon name="sliders" size={20} color={theme.action} />
                </Pressable>
              </View>
            ) : null}
          </View>
          {editable && !level.location_id ? (
            <FirstEntry
              piece={{ inventory_item_id: item.id }}
              name={fullName(identify(item).name) || title}
              disabled={busy}
              onSaved={() => {
                setNotice(`Primera entrada registrada: ${fullName(identify(item).name) || title}.`);
                setUndo(null);
                setDetailKey("");
                void load();
              }}
            />
          ) : null}
        </View>
        {open === key ? (
          <View style={styles.form}>
            <ChipRow accessibilityLabel="Tipo de movimiento">
              {MOVEMENT_TYPE_OPTIONS.map((option) => {
                const selected = type === option.value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => {
                      setType(option.value);
                      setError("");
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ChipRow>
            {help ? <Text style={styles.itemSub}>{help}</Text> : null}
            {type === "ajuste" && level.reserved_quantity ? (
              <Text style={styles.itemSub}>
                Incluye en la cuenta lo reservado en pedidos ({level.reserved_quantity}) si sigue en
                tu almacén.
              </Text>
            ) : null}
            <Text style={styles.label}>{type === "ajuste" ? "Stock contado" : "Unidades"}</Text>
            <TextInput
              value={quantity}
              onChangeText={(text) => {
                setQuantity(text);
                setError("");
              }}
              onSubmitEditing={() => void submit(item, level)}
              keyboardType="number-pad"
              inputMode="numeric"
              accessibilityLabel={type === "ajuste" ? "Stock contado" : "Unidades"}
              placeholder={type === "ajuste" ? String(level.stocked_quantity ?? 0) : "1"}
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            <Text style={styles.label}>
              {type === "ajuste" ? "Motivo (obligatorio)" : "Motivo (opcional)"}
            </Text>
            <TextInput
              value={reason}
              onChangeText={(text) => {
                setReason(text);
                setError("");
              }}
              onSubmitEditing={() => void submit(item, level)}
              maxLength={300}
              accessibilityLabel="Motivo"
              placeholder="Ej.: conteo físico, rotura, compra a proveedor"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            <Pressable
              onPress={() => void submit(item, level)}
              disabled={busy}
              accessibilityRole="button"
              style={[styles.submit, busy && styles.disabled]}
            >
              <Text style={styles.submitText}>{busy ? "Guardando…" : "Registrar movimiento"}</Text>
            </Pressable>
          </View>
        ) : null}
      </Reveal>
    );
  }

  function removeChip(label: string, onPress: () => void) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityLabel={"Quitar filtro " + label}
        onPress={onPress}
        style={({ pressed }) => [styles.filterChip, pressed && styles.disabled]}
      >
        <Text style={styles.filterChipText}>{label}</Text>
        <Icon name="close" size={16} color={theme.action} />
      </Pressable>
    );
  }
  const searchControls = items.length ? (
    <View style={styles.search}>
      <View style={styles.searchRow}>
        <View style={styles.searchInput}>
          <SearchField
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setShown(PAGE);
            }}
            placeholder="Producto, talla o SKU"
            accessibilityLabel="Buscar en inventario"
            autoCapitalize="none"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            activeCount
              ? "Filtros de inventario, " + activeCount + " activos"
              : "Filtros de inventario"
          }
          accessibilityState={{ expanded: quickOpen }}
          onPress={() => setQuickOpen((value) => !value)}
          style={({ pressed }) => [
            styles.filterButton,
            quickOpen && styles.filterButtonOpen,
            pressed && styles.disabled,
          ]}
        >
          <Icon name="sliders" size={18} color={theme.action} />
          <Text style={styles.filterChipText}>Filtros{activeCount ? " · " + activeCount : ""}</Text>
        </Pressable>
      </View>
      {filtered ? (
        <>
          <View style={styles.searchResult}>
            <Text accessibilityLiveRegion="polite" style={styles.itemSub}>
              {visible.length} de {rows.length} registros cargados
              {pricePolicy.suspended ? " · sin aplicar precio" : ""}
            </Text>
            <Pressable accessibilityRole="button" onPress={clear} style={styles.inlineLink}>
              <Text style={styles.linkText}>Limpiar filtros</Text>
            </Pressable>
          </View>
          {activeCount ? (
            <ChipRow wrap accessibilityLabel="Filtros activos">
              {activeDimensions.map((key) =>
                removeChip(dimensions[key] + " · " + filters[key], () =>
                  changeFilters({ ...filters, [key]: undefined }),
                ),
              )}
              {filters.min || filters.max
                ? removeChip(
                    (filters.min || "0") +
                      " – " +
                      (filters.max || "∞") +
                      " USD" +
                      (pricePolicy.suspended ? " · no aplicado" : ""),
                    () => changeFilters({ ...filters, min: undefined, max: undefined }),
                  )
                : null}
              {stock !== "all" ? removeChip(stockLabels[stock], () => changeStock("all")) : null}
            </ChipRow>
          ) : null}
        </>
      ) : null}
      {quickOpen ? (
        <View style={styles.quickPanel}>
          <PillGroup<QuickDimension>
            accessibilityLabel="Tipo de filtro"
            options={quickDimensions.map((key) => ({ value: key, label: dimensions[key] }))}
            value={quickDimension}
            onChange={setQuickDimension}
          />
          <PillGroup
            accessibilityLabel={"Filtrar por " + dimensions[quickDimension]}
            options={[
              { value: "", label: "Todos" },
              ...quickChoices.map(({ value, count }) => ({ value, label: value + " · " + count })),
            ]}
            value={filters[quickDimension] ?? ""}
            onChange={(value) =>
              changeFilters({ ...filters, [quickDimension]: value || undefined })
            }
          />
          {!quickChoices.length ? (
            <Text style={styles.itemSub}>No hay opciones con los filtros actuales.</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <OperationList
      title="Inventario"
      subtitle={
        editable
          ? "Consulta y registra las entradas, salidas y ajustes de tu tienda."
          : "Consulta las existencias disponibles para tu rol."
      }
      loading={loading}
      error={error}
      scope={!items.length && seller ? "Tienda · " + seller.name : undefined}
      empty="Esta tienda aún no tiene artículos de inventario."
      isEmpty={!items.length}
      onRefresh={() => void load()}
    >
      <Pressable
        onPress={() => router.push("/movements")}
        accessibilityRole="button"
        style={styles.historyLink}
      >
        <Icon name="list" size={18} color={theme.action} />
        <Text style={styles.linkText}>Ver todos los movimientos</Text>
      </Pressable>
      {notice ? (
        <View style={styles.noticeRow}>
          <Text accessibilityRole="alert" style={[styles.notice, { flex: 1, marginBottom: 0 }]}>
            {notice}
          </Text>
          {undo ? (
            <Button
              title="Deshacer"
              variant="secondary"
              disabled={!!saving}
              onPress={() => void record(undo.item, undo.level, undo.movement)}
            />
          ) : null}
        </View>
      ) : null}
      {items.length ? (
        <InventoryInsights
          key={seller?.id}
          rows={visible}
          analysis={analysis}
          setAnalysis={setAnalysis}
          filters={filters}
          change={changeFilters}
          filtered={filtered}
          priceSource={priceSource}
          retryPrices={() => void load()}
          warning={warning}
          partial={truncated || loading}
          activity={activity}
          loadActivity={() => void loadActivity()}
        />
      ) : null}
      {items.length ? (
        <OperationSummary
          store={seller?.name}
          scope="Registros por estado"
          states={matches.map((row) => stockState(row.level))}
          options={[
            { value: "all", label: "Todos" },
            { value: "empty", label: "Sin stock" },
            { value: "low", label: "1–2 uds." },
            { value: "available", label: "Más de 2" },
            { value: "unknown", label: "Sin datos" },
          ]}
          value={stock}
          onChange={changeStock}
        />
      ) : null}
      {searchControls}
      {items.length && !analysis ? (
        <Section first title={`Registros · ${visible.length}`}>
          {visible.length ? (
            <ResponsiveManagementList
              caption="Inventario por almacén"
              rows={drawn.flat()}
              rowKey={(row) => row.key}
              actionLabel={(row) => `Ver inventario de ${row.title}`}
              onOpen={(row) => {
                setOpen("");
                setDetailKey(row.key);
              }}
              columns={[
                {
                  id: "item",
                  label: "Artículo",
                  width: severalPlaces ? "33%" : "48%",
                  render: (row) => row.title,
                },
                {
                  id: "sku",
                  label: "SKU",
                  width: severalPlaces ? "21%" : "30%",
                  render: (row) => row.sku || "—",
                },
                ...(severalPlaces
                  ? [
                      {
                        id: "location",
                        label: "Almacén",
                        width: "24%",
                        render: (row: (typeof rows)[number]) => row.level.location?.name || "—",
                      },
                    ]
                  : []),
                {
                  id: "stock",
                  label: "Existencias",
                  width: "11%",
                  render: (row) => renderQuantity(row.level),
                },
              ]}
              renderCompact={() => drawn.map(renderProduct)}
            />
          ) : (
            <View style={{ padding: 12, gap: 8 }}>
              <Text style={styles.itemSub}>Ningún artículo coincide con la búsqueda.</Text>
              <Button title="Limpiar filtros" variant="secondary" onPress={clear} />
            </View>
          )}
        </Section>
      ) : null}
      {!analysis && products.length > drawn.length ? (
        <View style={{ marginTop: 16 }}>
          <Button
            title={`Ver más · quedan ${products.length - drawn.length}`}
            variant="secondary"
            onPress={() => setShown((count) => count + PAGE)}
          />
        </View>
      ) : null}
      {truncated ? (
        <Text style={styles.itemSub}>
          Hay más artículos de los que se muestran. Usa Movimientos para los demás.
        </Text>
      ) : null}
      {selected ? (
        <ManagementPanel
          wide
          title={selected.title}
          onClose={() => {
            setDetailKey("");
            setOpen("");
          }}
        >
          {notice ? (
            <Text accessibilityRole="alert" style={styles.notice}>
              {notice}
            </Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.itemSub}>
              {error}
            </Text>
          ) : null}
          {renderLevel(selected)}
        </ManagementPanel>
      ) : null}
    </OperationList>
  );
}

/** The product at a glance: the size and the SKU alone do not say which one it is. */
function Photo({ url }: { url?: string | null }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.photo}>
      {url ? (
        <Image
          source={{ uri: mediaVariant(url, 400) }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Icon name="package" size={20} color={theme.muted} />
      )}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    historyLink: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 8,
    },
    linkText: { color: theme.action, fontSize: 14, fontWeight: "500" },
    inlineLink: { minHeight: 44, justifyContent: "center" },
    search: { marginBottom: 12, gap: 8 },
    searchRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
    searchInput: { flex: 1, minWidth: 150 },
    filterButton: {
      flexDirection: "row",
      gap: 6,
      minHeight: 44,
      paddingHorizontal: 12,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      backgroundColor: theme.surface,
    },
    filterButtonOpen: { borderColor: theme.action, backgroundColor: theme.selectedSurface },
    filterChip: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
      paddingHorizontal: 10,
    },
    filterChipText: { color: theme.action, fontWeight: "600", fontSize: 14 },
    searchResult: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 8,
    },
    quickPanel: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      backgroundColor: theme.surface,
      padding: 10,
      gap: 10,
    },
    productHeading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingHorizontal: 14,
      paddingTop: 14,
    },
    photo: {
      width: 44,
      height: 52,
      borderRadius: 8,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.background,
    },
    productLink: {
      flex: 1,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    productTitle: { flexShrink: 1, color: theme.text, fontSize: 16, fontWeight: "700" },
    variantTitle: { fontWeight: "600" },
    noticeRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
    itemBlock: {
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    // Name and stock on top, actions underneath: the buttons no longer squeeze the name.
    itemRow: { paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
    itemTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    itemBottom: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    itemDetails: { flex: 1 },
    itemTitle: { color: theme.text, fontWeight: "500", fontSize: 14 },
    itemSub: { color: theme.muted, fontSize: 12, marginTop: 4 },
    quantity: {
      minWidth: 36,
      paddingHorizontal: 6,
      paddingVertical: 4,
      borderRadius: 9,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      textAlign: "center",
      color: theme.text,
      fontSize: 16,
      fontWeight: "600",
    },
    adjusters: { flexDirection: "row", gap: 8 },
    adjustButton: {
      width: 44,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
    },
    disabled: { opacity: 0.45 },
    form: { paddingHorizontal: 14, paddingBottom: 16, gap: 8 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      justifyContent: "center",
    },
    chipSelected: { backgroundColor: theme.action, borderColor: theme.action },
    chipText: { color: theme.text, fontSize: 13 },
    chipTextSelected: { color: theme.onAction, fontWeight: "600" },
    label: { color: theme.text, fontSize: 13, fontWeight: "500", marginTop: 4 },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
    },
    submit: {
      minHeight: 48,
      borderRadius: 12,
      backgroundColor: theme.action,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 6,
    },
    submitText: { color: theme.onAction, fontSize: 15, fontWeight: "600" },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  });
