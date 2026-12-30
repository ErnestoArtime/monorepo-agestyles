import { explainError } from "@agestyles/api-client/error-cause";
import { FirstEntry } from "../../components/first-entry";
import { OperationSummary } from "../../components/operation-summary";
import { ManagementPanel, ResponsiveManagementList } from "../../components/management-list";
import { useNotice } from "../../hooks/use-notice";
import { Button, ChipRow, PopWhen, Reveal, SearchField } from "@agestyles/ui-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { Icon } from "@agestyles/icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section, hasPermission } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { variantLabel } from "../../lib/variants";
import { useStockAlert } from "../../hooks/use-stock-alert";
import { useAttempt } from "../../hooks/use-attempt";
import { isNetworkError } from "../../lib/network";
import { fetchAll } from "../../lib/pages";
import { plain } from "../../lib/product-list";
import { freeUnits } from "../../lib/stock-edit";
import {
  MOVEMENT_PATH,
  MOVEMENT_TYPE_OPTIONS,
  movementErrorMessage,
  type MovementType,
} from "../../lib/inventory-movements";

type InventoryItem = {
  id: string;
  title?: string;
  sku?: string;
  /** Its product, on sale or not: the drafts of an import have no offer yet (AG-238). */
  variants?: {
    title?: string;
    product?: { id: string; title?: string; thumbnail?: string | null } | null;
  }[];
  location_levels?: {
    id?: string;
    location_id?: string;
    stocked_quantity?: number;
    /** Held by open orders: still in the warehouse, no longer for sale. */
    reserved_quantity?: number;
    location?: { name?: string };
  }[];
};
/** Which product an item is of, and which of its variants. */
type ItemName = {
  id: string;
  product: string;
  variant: string | null;
  thumbnail?: string | null;
};
const fullName = (name?: ItemName) =>
  name?.product ? [name.product, name.variant].filter(Boolean).join(" · ") : "";
type Level = NonNullable<InventoryItem["location_levels"]>[number];

/** Rows drawn at once: a store can have hundreds, and each one has its own buttons. */
const PAGE = 40;

export default function InventoryScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, seller, member } = useBusiness();
  const [items, setItems] = useState<InventoryItem[]>([]);
  // Offer inventory items carry the variant name («Default»); show the product instead.
  const [names, setNames] = useState<Map<string, ItemName>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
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
  const [type, setType] = useState<MovementType>("alta");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const editable = hasPermission(member, "inventory_items", "edit");
  const seesProducts = hasPermission(member, "products");
  // «3 artículos agotados» opens it already filtered (AG-249).
  const { stock: asked } = useLocalSearchParams<{ stock?: string }>();

  useEffect(() => {
    setOpen("");
    setDetailKey("");
    setItems([]);
    setStock(asked === "empty" || asked === "low" ? asked : "all");
    setNames(new Map());
  }, [seller?.id, asked]);

  const load = useCallback(async () => {
    if (!seller) return;
    setLoading(true);
    setError("");
    try {
      const { rows, complete } = await fetchAll<InventoryItem>(
        request,
        "/vendor/inventory-items?fields=id,title,sku,variants.title,variants.product.id,variants.product.title,variants.product.thumbnail,location_levels.id,location_levels.location_id,location_levels.stocked_quantity,location_levels.reserved_quantity,location_levels.location.name",
        "inventory_items",
      );
      setItems(rows);
      setTruncated(!complete);
      try {
        const { regions } = await request<{ regions: { id: string }[] }>("/store/regions");
        const [offerData, productData] = await Promise.all([
          fetchAll<{
            id: string;
            sku?: string;
            product_id: string;
            product?: { title?: string; thumbnail?: string | null };
            product_variant?: { title?: string };
          }>(
            request,
            `/store/offers?region_id=${regions[0]?.id ?? ""}&seller_id=${seller.id}&fields=id,sku,product_id,product.title,product.thumbnail,product_variant.title`,
            "offers",
          ),
          fetchAll<{ id: string; title?: string }>(
            request,
            "/vendor/products?fields=id,title",
            "products",
          ).catch(() => ({ rows: [] as { id: string; title?: string }[] })),
        ]);
        const productTitles = new Map(
          productData.rows.map((product) => [product.id, product.title ?? ""]),
        );
        setNames(
          new Map(
            offerData.rows
              .filter((offer) => offer.sku)
              .map((offer) => {
                const product = productTitles.get(offer.product_id) || offer.product?.title || "";
                return [
                  offer.sku as string,
                  {
                    id: offer.product_id,
                    product,
                    variant: variantLabel(offer.product_variant?.title),
                    thumbnail: offer.product?.thumbnail,
                  },
                ];
              }),
          ),
        );
      } catch {
        // Names are a convenience; the inventory still lists SKUs.
      }
    } catch (cause) {
      setError(explainError(cause, "No se pudo consultar el inventario de esta tienda."));
    } finally {
      setLoading(false);
    }
  }, [request, seller]);
  useEffect(() => {
    void load();
  }, [load]);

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
        `Movimiento registrado: ${fullName(nameOf(item)) || variantLabel(item.title) || item.sku || "artículo"}.`,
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

  function openProduct(name: ItemName) {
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
    const value = Number(quantity);
    if (!Number.isInteger(value) || value < 0 || (type !== "ajuste" && value === 0)) {
      setError(
        type === "ajuste"
          ? "Indica el stock contado con un número entero."
          : "Indica una cantidad entera mayor que cero.",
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

  /** By its variant, as the drafts have no offer; the offer for the items without that link. */
  function nameOf(item: InventoryItem): ItemName | undefined {
    const linked = item.variants?.find(({ product }) => product?.title);
    if (linked?.product?.title)
      return {
        id: linked.product.id,
        product: linked.product.title,
        variant: variantLabel(linked.title),
        thumbnail: linked.product.thumbnail,
      };
    return item.sku ? names.get(item.sku) : undefined;
  }
  const rows = items.flatMap((item) =>
    (item.location_levels?.length ? item.location_levels : [{} as Level]).map((level, index) => ({
      key: `${item.id}-${level.location_id ?? index}`,
      item,
      level,
      title: fullName(nameOf(item)) || variantLabel(item.title) || item.sku || "Artículo",
      name: nameOf(item),
    })),
  );
  // As in Productos: without accents and in any order.
  const words = plain(query).split(/\s+/).filter(Boolean);
  const matches = rows.filter(({ item, level, title }) => {
    const text = plain(`${title} ${item.sku ?? ""} ${level.location?.name ?? ""}`);
    return words.every((word) => text.includes(word));
  });
  function stockState(level: Level) {
    const n = freeUnits(level);
    return n == null ? "unknown" : n <= 0 ? "empty" : n <= 2 ? "low" : "available";
  }
  /** Amber only for what the store wants to be warned of: a single piece is normal in most. */
  const isShort = (level: Level) => {
    const units = freeUnits(level);
    return units != null && units > 0 && units <= threshold;
  };
  const visible = matches.filter((row) => stock === "all" || stockState(row.level) === stock);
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
          <Text style={styles.itemSub}>{total === 1 ? "1 unidad" : `${total} unidades`}</Text>
        </View>
        {group.map((row) => renderLevel({ ...row, title: row.name?.variant ?? "Única" }, true))}
      </View>
    );
  }
  function renderLevel({ item, level, key, title }: (typeof rows)[number], inside = false) {
    const busy = saving === key;
    const help = MOVEMENT_TYPE_OPTIONS.find((option) => option.value === type)?.help;
    return (
      <Reveal key={key} id={`stock-${key}`} style={inside ? undefined : styles.itemBlock}>
        <View style={styles.itemRow}>
          <View style={styles.itemTop}>
            {inside ? null : <Photo url={nameOf(item)?.thumbnail} />}
            <View style={styles.itemDetails}>
              <Text style={[styles.itemTitle, inside && styles.variantTitle]}>{title}</Text>
              <Text style={styles.itemSub}>
                {item.sku ? `SKU ${item.sku}` : "Sin SKU"}
                {level.location?.name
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
                    title: fullName(nameOf(item)) || title,
                    ...(seesProducts && nameOf(item)
                      ? { product_id: nameOf(item)!.id, product: nameOf(item)!.product }
                      : {}),
                  },
                });
              }}
              accessibilityRole="link"
              accessibilityLabel={`Historial de ${fullName(nameOf(item)) || title}`}
              style={styles.inlineLink}
            >
              <Text style={styles.linkText}>Historial</Text>
            </Pressable>
            {seesProducts && !inside && nameOf(item) ? (
              <Pressable
                onPress={() => openProduct(nameOf(item)!)}
                accessibilityRole="link"
                accessibilityLabel={`Ver el producto ${nameOf(item)!.product}`}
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
                  accessibilityLabel={`Registrar baja de una unidad de ${fullName(nameOf(item)) || title}`}
                  style={[styles.adjustButton, busy && styles.disabled]}
                >
                  <Icon name="minus" size={20} color={theme.action} />
                </Pressable>
                <Pressable
                  onPress={() => void record(item, level, { type: "alta", quantity: 1 })}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Registrar alta de una unidad de ${fullName(nameOf(item)) || title}`}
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
              name={fullName(nameOf(item)) || title}
              disabled={busy}
              onSaved={() => {
                setNotice(`Primera entrada registrada: ${fullName(nameOf(item)) || title}.`);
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
                    onPress={() => setType(option.value)}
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
              onChangeText={setQuantity}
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
              onChangeText={setReason}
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
      {items.length ? (
        <OperationSummary
          store={seller?.name}
          scope={query.trim() ? "Búsqueda" : "Registros cargados"}
          states={matches.map((row) => stockState(row.level))}
          options={[
            { value: "all", label: "Todos" },
            { value: "empty", label: "Sin stock" },
            { value: "low", label: "1–2 uds." },
            { value: "available", label: "Más de 2" },
            { value: "unknown", label: "Sin datos" },
          ]}
          value={stock}
          onChange={setStock}
        />
      ) : null}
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
        // The search sits above the list, like the one in Productos, not inside its frame.
        <View style={styles.search}>
          <SearchField
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setShown(PAGE);
            }}
            placeholder="Buscar artículo, SKU o almacén"
          />
        </View>
      ) : null}
      {items.length ? (
        <Section first title={`Existencias · ${visible.length}`}>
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
                { id: "item", label: "Artículo", width: "33%", render: (row) => row.title },
                { id: "sku", label: "SKU", width: "21%", render: (row) => row.item.sku || "—" },
                {
                  id: "location",
                  label: "Almacén",
                  width: "24%",
                  render: (row) => row.level.location?.name || "—",
                },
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
              <Button
                title="Limpiar filtros"
                variant="secondary"
                onPress={() => {
                  setQuery("");
                  setStock("all");
                }}
              />
            </View>
          )}
        </Section>
      ) : null}
      {products.length > drawn.length ? (
        <Button
          title={`Ver más · quedan ${products.length - drawn.length}`}
          variant="secondary"
          onPress={() => setShown((count) => count + PAGE)}
        />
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
    search: { marginBottom: 14 },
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
