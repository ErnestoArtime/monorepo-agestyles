import { type Brand, BrandPicker, useBrands } from "./brand-picker";
import {
  activeValues,
  ATTRIBUTE_FIELDS,
  isGlobal,
  isSizeAttribute,
  type Attribute,
} from "../lib/codifiers";
import { explainError } from "@agestyles/api-client/error-cause";
import { Icon, type IconName } from "@agestyles/icons";
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  PillGroup,
  Reveal,
  SheetBody,
  StatusBadge,
  useReducedMotion,
  type BadgeTone,
} from "@agestyles/ui-native";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import type { OfferPrice } from "../lib/offer-skus";
import {
  hasEdits,
  isDefaultVariant,
  priceText,
  productEditBody,
  saleProblem,
  saleRows,
  type NewVariant,
  type SaleDraft,
  type SellerProduct,
  type SellerVariant,
  type VariantDraft,
  type VariantSale,
} from "../lib/product-edit";
import { money } from "../lib/admin";
import { newAttemptId } from "../hooks/use-attempt";
import { MOVEMENT_PATH, movementErrorMessage } from "../lib/inventory-movements";
import { mayBeSaved } from "../lib/network";
import {
  stepUnits,
  stockChanges,
  unitsText,
  type StockChange,
  type StockDrafts,
} from "../lib/stock-edit";
import type { VariantDiscount } from "../lib/product-discounts";
import type { ProductMediaUpdate } from "../lib/product-media";
import { productStatusLabel } from "../lib/status-labels";
import {
  canAddDefaultVariant,
  deriveVariantAxes,
  remainingValues,
  sizeChoices,
  withListedValues,
  hasVariantCombination,
  type VariantAxis,
} from "../lib/variant-options";
import { ProductDiscounts } from "./product-discounts";
import { ProductPhotoEditor, type ProductMedia } from "./product-photo-editor";
import { ProductShare } from "./product-share";
import { ProductSpecifications, type SpecificationsView } from "./product-specifications";

export const STATUS_TONE: Record<string, BadgeTone> = {
  published: "success",
  proposed: "warning",
  draft: "neutral",
  rejected: "error",
};

type Props = {
  /** The products of the list, in its order: the sheet goes from one to the next. */
  items: SellerProduct[];
  openId: string;
  onMove: (id: string) => void;
  prices: ReadonlyMap<string, OfferPrice>;
  canEdit: boolean;
  canManage: boolean;
  /** May record what comes in and goes out of the stock (AG-238). */
  canStock: boolean;
  photoLimit?: number | null;
  /** Opens straight in edit mode (links from other screens). */
  startEditing?: boolean;
  onClose: () => void;
  /** The product changed at once (drafts): the list has to be read again. */
  onApplied: () => void;
};

/** What the frame needs from the product being edited when someone wants to leave. */
type EditorHandle = { busy: boolean; dirty: boolean; discard: () => void };
/** Editing the product, or with units written and not saved: the sheet stays on it. */
type Hold = "editing" | "stock" | null;

/**
 * The sheet of a product and, to its sides, those of the ones before and after in the list
 * (AG-235). They are already loaded when they come in, by swiping or with the arrows. While one is
 * being edited it stays put.
 */
export function ProductSheet({
  items,
  openId,
  onMove,
  prices,
  startEditing,
  onClose,
  ...page
}: Props) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const reduced = useReducedMotion();
  const [first] = useState(openId);
  const [hold, setHold] = useState<Hold>(startEditing && page.canEdit ? "editing" : null);
  const editing = hold === "editing";
  const [discarding, setDiscarding] = useState(false);
  const [width, setWidth] = useState(0);
  // The neighbours wait for the product that was opened, which is the one being looked at.
  const [neighbours, setNeighbours] = useState(false);
  const editor = useRef<EditorHandle | null>(null);
  const scroller = useRef<ScrollView>(null);
  /** The pages are really on the open product: until then their position says nothing. */
  const arrived = useRef(false);
  /** Where an arrow is taking us: what goes past meanwhile is not a stop. */
  const heading = useRef<ReturnType<typeof setTimeout> | null>(null);
  const index = items.findIndex(({ id }) => id === openId);
  const item = items[index];

  const at = useRef(index);
  at.current = index;
  // Only when the pages change size or number; moving between them scrolls by itself. Android may
  // drop the order if it comes before the pages are laid out, and the sheet would stay on the
  // first product under the title of another one: it is repeated until it gets there.
  useLayoutEffect(() => {
    if (!width || at.current < 0) return;
    const place = () => scroller.current?.scrollTo({ x: at.current * width, animated: false });
    arrived.current = at.current === 0;
    place();
    let tries = 0;
    const timer = setInterval(() => {
      if ((tries += 1) > 40) arrived.current = true;
      if (arrived.current) clearInterval(timer);
      else place();
    }, 150);
    return () => clearInterval(timer);
  }, [width, items.length]);
  useEffect(
    () => () => {
      if (heading.current) clearTimeout(heading.current);
    },
    [],
  );

  function go(step: number) {
    const next = items[index + step];
    if (!next || !width || hold) return;
    if (heading.current) clearTimeout(heading.current);
    arrived.current = true;
    heading.current = setTimeout(() => (heading.current = null), 700);
    scroller.current?.scrollTo({ x: (index + step) * width, animated: !reduced });
    onMove(next.id);
  }

  function onScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, layoutMeasurement } = nativeEvent;
    // While the sheet changes size the offset still belongs to the old one.
    if (Math.abs(layoutMeasurement.width - width) > 1) return;
    if (!arrived.current) {
      arrived.current = Math.abs(contentOffset.x - index * width) < 2;
      return;
    }
    if (hold || heading.current) return;
    const next = items[Math.round(contentOffset.x / width)];
    if (next && next.id !== openId) onMove(next.id);
  }

  function leave() {
    if (!hold) return onClose();
    if (editor.current?.busy) return;
    if (editor.current?.dirty) setDiscarding(true);
    else editor.current?.discard();
  }

  if (!item) return null;
  return (
    <>
      <BottomSheet
        visible
        fill
        editor={editing}
        onClose={leave}
        title={editing ? "Editar producto" : item.title || "Producto"}
      >
        {items.length > 1 && !hold ? (
          <View style={styles.pager}>
            <IconAction
              icon="arrowLeft"
              label="Producto anterior"
              color={theme.action}
              disabled={index === 0}
              onPress={() => go(-1)}
            />
            <Text accessibilityLiveRegion="polite" style={styles.hint}>
              {index + 1} de {items.length}
            </Text>
            <IconAction
              icon="arrowRight"
              label="Producto siguiente"
              color={theme.action}
              disabled={index === items.length - 1}
              onPress={() => go(1)}
            />
          </View>
        ) : null}
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          scrollEnabled={!hold}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
          onScroll={onScroll}
          onScrollBeginDrag={() => {
            if (heading.current) clearTimeout(heading.current);
            heading.current = null;
            arrived.current = true;
          }}
          style={styles.flex}
        >
          {width
            ? items.map((product, at) => {
                const active = at === index;
                return (
                  <View
                    key={product.id}
                    // Out of sight, but not of the keyboard nor of a screen reader.
                    aria-hidden={!active}
                    // Nothing can be written in a product that is not the one of the title.
                    pointerEvents={active ? "auto" : "none"}
                    ref={(node) => setInert(node, !active)}
                    style={{ width }}
                  >
                    {active || (neighbours && Math.abs(at - index) === 1) ? (
                      <ProductPage
                        {...page}
                        item={product}
                        price={prices.get(product.id)}
                        active={active}
                        startEditing={startEditing && product.id === first}
                        editor={editor}
                        onLeave={leave}
                        onHold={setHold}
                        onReady={() => setNeighbours(true)}
                      />
                    ) : null}
                  </View>
                );
              })
            : null}
        </ScrollView>
      </BottomSheet>
      <ConfirmDialog
        visible={discarding}
        tone="warning"
        title="¿Descartar los cambios?"
        message={
          editing
            ? "Lo que has cambiado en este producto no se guardará."
            : "Las cantidades que has cambiado no se guardarán."
        }
        primary={{
          label: editing ? "Seguir editando" : "Seguir aquí",
          onPress: () => setDiscarding(false),
        }}
        secondary={{
          label: "Descartar",
          onPress: () => {
            setDiscarding(false);
            editor.current?.discard();
          },
        }}
        onClose={() => setDiscarding(false)}
      />
    </>
  );
}

/** In a browser the tab key would otherwise walk into the pages at the sides. */
function setInert(node: unknown, inert: boolean) {
  if (Platform.OS === "web") (node as HTMLElement | null)?.toggleAttribute("inert", inert);
}

/** Everything the sheet shows of a product, read at once (AG-235). */
type ProductDetails = {
  brand?: Brand | null;
  direct_edit?: boolean;
  pending?: boolean;
  sale?: VariantSale[] | null;
  can_sell?: boolean;
  media?: ProductMedia;
  discounts?: VariantDiscount[];
  specifications?: SpecificationsView;
};

/**
 * One product with two modes (AG-177). Reading and editing show the same blocks in the
 * same order: photos, information, variants, characteristics. Reading never writes; editing
 * turns each block into fields and everything leaves with a single «Guardar cambios».
 */
function ProductPage({
  item,
  price,
  canEdit,
  canManage,
  canStock,
  photoLimit,
  startEditing = false,
  active,
  editor,
  onLeave,
  onHold,
  onReady,
  onApplied,
}: Pick<
  Props,
  "canEdit" | "canManage" | "canStock" | "photoLimit" | "startEditing" | "onApplied"
> & {
  item: SellerProduct;
  price?: OfferPrice;
  /** The one in view; the others only wait loaded at its sides. */
  active: boolean;
  editor: RefObject<EditorHandle | null>;
  onLeave: () => void;
  onHold: (hold: Hold) => void;
  onReady: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useNotice();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);

  const [title, setTitle] = useState(item.title ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [media, setMedia] = useState<ProductMediaUpdate>({});
  const [mediaBusy, setMediaBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, VariantDraft>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<NewVariant[]>([]);
  const [specifications, setSpecifications] = useState<Record<string, string> | undefined>();
  const [adding, setAdding] = useState(false);
  const [sale, setSale] = useState<VariantSale[] | null>(null);
  const [directEdit, setDirectEdit] = useState(false);
  const [canSell, setCanSell] = useState(false);
  const [saleDrafts, setSaleDrafts] = useState<Record<string, SaleDraft>>({});
  const [publishing, setPublishing] = useState(false);
  const [revision, setRevision] = useState(0);
  /** Null while it comes; `undefined` parts are read by each block on its own. */
  const [details, setDetails] = useState<ProductDetails | null>(null);
  /**
   * The movement whose answer was lost: it may be saved or not, so nothing else is counted until
   * that same one is sent again, with its same mark, or the sheet reads the stock again.
   */
  const [unsure, setUnsure] = useState<(StockChange & { request_id: string }) | null>(null);
  const [stockDrafts, setStockDrafts] = useState<StockDrafts>({});
  const [reading, setReading] = useState<"loading" | "ready" | "failed">("loading");

  const variants = item.variants ?? [];
  const published = item.status === "published";
  const brands = useBrands(editing && directEdit);
  const [currentBrand, setCurrentBrand] = useState<Brand | null>(null);
  const [brand, setBrand] = useState<Brand | null | undefined>();
  const changedBrand = brand !== undefined && brand?.id !== currentBrand?.id;
  const edit = {
    title,
    description,
    media,
    drafts,
    removed,
    added,
    specifications,
    sale: saleDrafts,
  };
  const known = sale ?? undefined;
  const dirty = changedBrand || hasEdits(item, edit, known) || adding;
  const movements = canStock && !editing ? stockChanges(sale ?? [], stockDrafts) : [];
  const counting = movements.length > 0 || unsure !== null;
  const priced = (sale ?? []).filter((row) => row.price != null).length;

  useEffect(() => {
    let current = true;
    setReading("loading");
    // One request per product waits for AgeStyles at a time: say so before anything is typed.
    request<ProductDetails>(`/vendor/agestyles/products/${item.id}/changes?full=1`)
      .then((result) => {
        if (!current) return;
        setDetails(result);
        setReading("ready");
        setCurrentBrand(result.brand ?? null);
        setSale(result.sale ?? null);
        setDirectEdit(result.direct_edit === true);
        setCanSell(result.can_sell === true);
        if (!result.pending) return;
        setPending(true);
        setEditing(false);
      })
      .catch(() => {
        if (current) setReading("failed");
      });
    return () => {
      current = false;
    };
  }, [item.id, request, revision]);

  useEffect(() => {
    if (active) onHold(editing ? "editing" : counting ? "stock" : null);
  }, [active, editing, counting, onHold]);
  useEffect(() => {
    if (active && reading !== "loading") onReady();
    // It only announces that the neighbours may start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reading]);
  // What each block receives: null while it comes, undefined if it has to ask for it.
  const part = <K extends "media" | "specifications">(key: K) =>
    details ? details[key] : reading === "failed" ? undefined : null;

  function begin() {
    setBrand(undefined);
    setTitle(item.title ?? "");
    setDescription(item.description ?? "");
    setMedia({});
    setDrafts({});
    setRemoved([]);
    setAdded([]);
    setSpecifications(undefined);
    setAdding(false);
    setSaleDrafts({});
    setStockDrafts({});
    setNotice("");
    setError("");
    setEditing(true);
  }

  useEffect(() => {
    if (!active) return;
    editor.current = {
      busy: saving || mediaBusy,
      dirty: editing ? dirty : counting,
      discard: () => {
        dropStock();
        setEditing(false);
      },
    };
  });

  async function save() {
    if (submitting.current || mediaBusy) return;
    setError("");
    if (brands.adding) return;
    if (!title.trim()) return setError("El nombre del producto no puede quedar vacío.");
    if (adding)
      return setError("Termina de añadir la variante nueva o cancélala antes de guardar.");
    if (variants.some(({ id }) => drafts[id] && !drafts[id].title.trim()))
      return setError("El nombre de la variante no puede quedar vacío.");
    const problem = saleProblem(saleRows(item, edit, known));
    if (problem) return setError(problem);
    if (!dirty) return setEditing(false);
    submitting.current = true;
    setSaving(true);
    try {
      const { status } = await request<{ status: "pending" | "applied" | null }>(
        `/vendor/agestyles/products/${item.id}/changes`,
        "POST",
        {
          ...productEditBody(item, edit, known),
          ...(changedBrand ? { brand_value_id: brand?.id ?? null } : {}),
        },
      );
      if (brand !== undefined) setCurrentBrand(brand);
      setBrand(undefined);
      setPending(status === "pending");
      setNotice(
        status === "pending"
          ? "Cambios enviados. AgeStyles los revisará; hasta entonces se ve la ficha actual. Los precios ya están guardados."
          : "Cambios guardados.",
      );
      setEditing(false);
      setRevision((count) => count + 1);
      if (status === "applied" || saleRows(item, edit, known).length) onApplied();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setError(
        /en revisión/i.test(text)
          ? "Este producto ya tiene cambios en revisión. Podrás enviar otros cuando AgeStyles los revise."
          : /obligatoria|required/i.test(text)
            ? "Faltan características obligatorias."
            : /^El SKU «|almacén|WhatsApp|lista de tallas/.test(text)
              ? text
              : explainError(cause, "No se pudieron guardar los cambios. Revisa los datos."),
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function saveStock() {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    const queue = [
      ...(unsure ? [unsure] : []),
      ...movements
        .filter(({ variant_id }) => variant_id !== unsure?.variant_id)
        .map((change) => ({ ...change, request_id: newAttemptId() })),
    ];
    let saved = 0;
    let lost: typeof unsure = null;
    try {
      for (const change of queue) {
        const { variant_id, ...movement } = change;
        lost = change;
        await request(MOVEMENT_PATH, "POST", {
          ...movement,
          reason: "Desde la ficha del producto",
        });
        lost = null;
        saved += 1;
        setStockDrafts(({ [variant_id]: _, ...rest }) => rest);
      }
      setNotice("Existencias guardadas.");
    } catch (cause) {
      if (!mayBeSaved(cause)) lost = null;
      setError(
        lost
          ? "No sabemos si se guardó. Pulsa «Reintentar»: no se contará dos veces."
          : movementErrorMessage(cause, "No se pudieron guardar las existencias."),
      );
    } finally {
      submitting.current = false;
      setSaving(false);
      setUnsure(lost);
      // What there is now, also if something was sold meanwhile or the server refused it.
      if (!lost) setRevision((count) => count + 1);
      if (saved) onApplied();
    }
  }

  /** Leaves the units as they are in the store, read again if one movement was left in doubt. */
  function dropStock() {
    setError("");
    setStockDrafts({});
    if (!unsure) return;
    setUnsure(null);
    setRevision((count) => count + 1);
  }

  async function publish() {
    if (submitting.current) return;
    submitting.current = true;
    setPublishing(true);
    setError("");
    try {
      await request(`/vendor/agestyles/products/${item.id}/changes`, "POST", { publish: true });
      setNotice("Publicado. En un minuto aparece en la Tienda.");
      onApplied();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setNotice(
        /WhatsApp/.test(text)
          ? `No se publicó. ${text}`
          : /precio/i.test(text)
            ? "No se publicó: pon antes el precio de al menos una variante."
            : `No se publicó. ${explainError(cause, "Inténtalo de nuevo.")}`,
      );
    } finally {
      submitting.current = false;
      setPublishing(false);
    }
  }

  return (
    <SheetBody
      editor={editing}
      footer={
        editing ? (
          <View style={styles.footer}>
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            <View style={styles.footerActions}>
              <Button
                title="Cancelar"
                variant="secondary"
                disabled={saving || brands.adding || mediaBusy}
                onPress={onLeave}
              />
              <Button
                title="Guardar cambios"
                loading={saving}
                disabled={mediaBusy || brands.adding || !dirty}
                onPress={() => void save()}
                style={styles.flex}
              />
            </View>
          </View>
        ) : counting ? (
          <View style={styles.footer}>
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            <View style={styles.footerActions}>
              <Button title="Cancelar" variant="secondary" disabled={saving} onPress={dropStock} />
              <Button
                title={unsure ? "Reintentar" : "Guardar existencias"}
                // Counting from a number that is being read again would add from an old one.
                disabled={!unsure && reading !== "ready"}
                loading={saving}
                onPress={() => void saveStock()}
                style={styles.flex}
              />
            </View>
          </View>
        ) : canEdit && !pending ? (
          <Button
            title="Editar producto"
            icon="edit"
            // What is typed must not be replaced by data still on its way.
            disabled={reading === "loading"}
            style={styles.flex}
            onPress={begin}
          />
        ) : undefined
      }
    >
      {/* The same blocks fade from reading to editing, so it reads as one sheet. */}
      <Reveal key={editing ? "editing" : "reading"} style={styles.sheet}>
        <StatusBadge
          label={productStatusLabel(item.status)}
          tone={STATUS_TONE[(item.status ?? "").toLowerCase()] ?? "neutral"}
        />
        {editing ? (
          <Text style={styles.hint}>
            {published && !directEdit
              ? "AgeStyles revisa el nombre, las fotos y las variantes antes de publicarlos. Los precios de tu tienda se guardan al momento."
              : "Los cambios se aplican al guardar."}
          </Text>
        ) : pending ? (
          <View style={styles.pending}>
            <Icon name="info" size={18} color={theme.warning} />
            <Text style={[styles.text, styles.flex]}>
              Hay cambios en revisión. Podrás editar otra vez cuando AgeStyles los revise.
            </Text>
          </View>
        ) : null}
        {reading === "failed" && !editing ? (
          <View style={styles.pending}>
            <Text accessibilityRole="alert" style={[styles.text, styles.flex]}>
              No se pudieron cargar todos los datos de este producto.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRevision((count) => count + 1)}
              style={styles.textAction}
            >
              <Text style={styles.link}>Reintentar</Text>
            </Pressable>
          </View>
        ) : null}
        {notice && !editing ? (
          <Text accessibilityRole="alert" style={styles.hint}>
            {notice}
          </Text>
        ) : null}

        {!editing && !pending && canEdit && canSell && sale && variants.length && !priced ? (
          <View style={styles.pending}>
            <Icon name="info" size={18} color={theme.warning} />
            <Text style={[styles.text, styles.flex]}>
              Aún no se vende: pulsa «Editar producto» y pon el precio y las existencias.
            </Text>
          </View>
        ) : null}
        {!editing && item.status === "draft" && canManage && directEdit && !pending && priced ? (
          <Button
            title="Publicar en la Tienda"
            loading={publishing}
            onPress={() => void publish()}
          />
        ) : null}

        <ProductPhotoEditor
          key={editing ? "edit" : "view"}
          id={item.id}
          preview={!editing}
          loaded={part("media")}
          thumbnail={item.thumbnail}
          limit={photoLimit}
          disabled={!editing || saving}
          onChange={setMedia}
          onBusy={setMediaBusy}
          onEdit={!editing && canEdit && !pending && reading !== "loading" ? begin : undefined}
        />

        <SheetSection title="Información">
          {currentBrand && (!editing || !directEdit) ? (
            <Text style={styles.text}>Marca · {currentBrand.name}</Text>
          ) : null}
          {editing ? (
            <>
              <Field label="Nombre">
                <TextInput
                  accessibilityLabel="Nombre del producto"
                  value={title}
                  onChangeText={setTitle}
                  editable={!saving}
                  maxLength={200}
                  placeholder="Nombre del producto"
                  placeholderTextColor={theme.placeholderText}
                  style={styles.input}
                />
              </Field>
              {directEdit ? (
                <Field label="Marca">
                  <BrandPicker
                    data={brands}
                    selected={brand === undefined ? currentBrand : brand}
                    choose={setBrand}
                    disabled={saving}
                    canAdd
                  />
                </Field>
              ) : null}
              <Field label="Descripción">
                <TextInput
                  accessibilityLabel="Descripción del producto"
                  value={description}
                  onChangeText={setDescription}
                  editable={!saving}
                  multiline
                  maxLength={5000}
                  textAlignVertical="top"
                  placeholder="Describe el producto"
                  placeholderTextColor={theme.placeholderText}
                  style={[styles.input, styles.description]}
                />
              </Field>
            </>
          ) : (
            <Text style={item.description ? styles.text : styles.hint}>
              {item.description || "Sin descripción."}
            </Text>
          )}
        </SheetSection>

        <SheetSection title={variants.length > 1 ? `Variantes (${variants.length})` : "Variantes"}>
          {variants.map((variant) => (
            <VariantRow
              key={variant.id}
              variant={variant}
              editing={editing}
              draft={drafts[variant.id]}
              removed={editing && removed.includes(variant.id)}
              canRemove={canManage}
              disabled={saving}
              sale={sale?.find((row) => row.variant_id === variant.id)}
              canSell={canSell}
              canStock={canStock}
              counted={reading === "ready" && !unsure}
              units={stockDrafts[variant.id]}
              onUnits={(units) => setStockDrafts((all) => ({ ...all, [variant.id]: units }))}
              saleDraft={saleDrafts[variant.id]}
              onSale={(draft) => setSaleDrafts((all) => ({ ...all, [variant.id]: draft }))}
              onDraft={(draft) => setDrafts((all) => ({ ...all, [variant.id]: draft }))}
              onRemove={(remove) =>
                setRemoved((ids) =>
                  remove ? [...ids, variant.id] : ids.filter((id) => id !== variant.id),
                )
              }
            />
          ))}
          {!variants.length && !added.length ? (
            <Text style={styles.hint}>Sin variantes.</Text>
          ) : null}
          {editing
            ? added.map((variant, index) => (
                <View key={`${variant.title}-${index}`} style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{variant.title}</Text>
                    <Text style={styles.hint}>
                      Nueva · {variant.sku ? `SKU ${variant.sku}` : "Sin SKU"}
                    </Text>
                  </View>
                  <IconAction
                    icon="trash"
                    label={`Quitar la variante nueva ${variant.title}`}
                    color={theme.error}
                    disabled={saving}
                    onPress={() => setAdded((all) => all.filter((_, i) => i !== index))}
                  />
                </View>
              ))
            : null}
          {editing ? (
            <AddVariant
              item={item}
              added={added}
              open={adding}
              disabled={saving}
              onOpen={setAdding}
              onAdd={(variant) => setAdded((all) => [...all, variant])}
            />
          ) : null}
        </SheetSection>

        {/* Applied at once and over the saved price, so not while that price is being edited. */}
        {!editing && priced ? (
          <ProductDiscounts
            key={revision}
            productId={item.id}
            variants={variants}
            canSell={canSell}
            loaded={details?.discounts}
            onChanged={(discounts) => {
              setDetails((current) => current && { ...current, discounts });
              onApplied();
            }}
          />
        ) : null}

        <ProductSpecifications
          key={editing ? "edit-specs" : "view-specs"}
          productId={item.id}
          loaded={part("specifications")}
          editing={editing}
          disabled={saving}
          onChange={setSpecifications}
        />

        {!editing && published ? (
          <ProductShare product={item} price={price} onNotice={setNotice} />
        ) : null}
      </Reveal>
    </SheetBody>
  );
}

function VariantRow({
  variant,
  editing,
  draft,
  removed,
  canRemove,
  disabled,
  sale,
  canSell,
  canStock,
  counted,
  units,
  onUnits,
  saleDraft,
  onSale,
  onDraft,
  onRemove,
}: {
  variant: SellerVariant;
  editing: boolean;
  draft?: VariantDraft;
  removed: boolean;
  canRemove: boolean;
  disabled: boolean;
  sale?: VariantSale;
  canSell: boolean;
  canStock: boolean;
  /** Its number is the one in the store right now, so it can be changed. */
  counted: boolean;
  /** Units written and not saved yet. */
  units?: string;
  onUnits: (units: string) => void;
  saleDraft?: SaleDraft;
  onSale: (draft: SaleDraft) => void;
  onDraft: (draft: VariantDraft) => void;
  onRemove: (remove: boolean) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [open, setOpen] = useState(false);
  const single = isDefaultVariant(variant);
  const name = single ? "Variante única" : (variant.title ?? "");
  const shown = draft ?? { title: variant.title ?? "", sku: variant.sku ?? "" };
  const expanded = editing && open && !removed;
  const typed = saleDraft ?? { price: priceText(sale?.price), stock: "" };
  const first = sale?.available == null;
  return (
    <View style={styles.variant}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={[styles.rowTitle, removed && styles.removed]}>
            {editing && !single ? shown.title || name : name}
          </Text>
          <Text style={styles.hint}>
            {removed ? "Se retirará al guardar" : (editing ? shown.sku : variant.sku) || "Sin SKU"}
          </Text>
        </View>
        {!editing && sale ? (
          <View style={styles.saleInfo}>
            <Text style={sale.price == null ? styles.hint : styles.rowTitle}>
              {sale.price == null ? "Sin precio" : money(sale.price)}
            </Text>
            {sale.available == null ? null : (
              <Text style={[styles.hint, sale.available <= 0 && { color: theme.error }]}>
                {sale.available > 0 ? `Quedan ${sale.available}` : "Agotada"}
              </Text>
            )}
          </View>
        ) : null}
        {editing && removed ? (
          <Pressable
            onPress={() => onRemove(false)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`No retirar ${name}`}
            style={styles.textAction}
          >
            <Text style={styles.link}>Deshacer</Text>
          </Pressable>
        ) : editing ? (
          <>
            <IconAction
              icon={open ? "chevronUp" : "edit"}
              label={open ? `Cerrar la edición de ${name}` : `Editar variante ${name}`}
              color={theme.action}
              expanded={open}
              disabled={disabled}
              onPress={() => setOpen((current) => !current)}
            />
            {canRemove ? (
              <IconAction
                icon="trash"
                label={`Retirar variante ${name}`}
                color={theme.error}
                disabled={disabled}
                onPress={() => onRemove(true)}
              />
            ) : null}
          </>
        ) : null}
      </View>
      {!editing && canStock && sale?.stock_at && sale.available != null ? (
        <View style={styles.units}>
          <Text style={[styles.hint, styles.flex]}>Existencias</Text>
          <UnitsButton
            icon="minus"
            label={`Quitar una unidad de ${name}`}
            disabled={disabled || !counted || Number(units || sale.available) <= 0}
            onPress={() => onUnits(stepUnits(units, sale.available!, -1))}
          />
          <TextInput
            accessibilityLabel={`Existencias de ${name}`}
            value={units ?? String(sale.available)}
            onChangeText={(text) => onUnits(unitsText(text))}
            editable={!disabled && counted}
            selectTextOnFocus
            keyboardType="number-pad"
            inputMode="numeric"
            style={[
              styles.input,
              styles.unitsInput,
              units !== undefined &&
                units !== "" &&
                Number(units) !== sale.available && { borderColor: theme.action },
            ]}
          />
          <UnitsButton
            icon="plus"
            label={`Añadir una unidad de ${name}`}
            disabled={disabled || !counted}
            onPress={() => onUnits(stepUnits(units, sale.available!, 1))}
          />
        </View>
      ) : null}
      {!editing && canStock && canSell && sale && sale.available == null ? (
        <Text style={styles.hint}>
          Sin existencias. Se ponen con el precio, en «Editar producto».
        </Text>
      ) : null}
      {editing && canSell && sale && !removed ? (
        <View style={styles.saleFields}>
          <View style={styles.flex}>
            <Field label="Precio (USD)">
              <TextInput
                accessibilityLabel={`Precio de ${name} en USD`}
                value={typed.price}
                onChangeText={(price) => onSale({ ...typed, price })}
                editable={!disabled}
                keyboardType="decimal-pad"
                inputMode="decimal"
                placeholder="0,00"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          </View>
          <View style={styles.flex}>
            {first ? (
              <Field label="Existencias">
                <TextInput
                  accessibilityLabel={`Existencias iniciales de ${name}`}
                  value={typed.stock}
                  onChangeText={(stock) => onSale({ ...typed, stock })}
                  editable={!disabled}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  placeholder="0"
                  placeholderTextColor={theme.placeholderText}
                  style={styles.input}
                />
              </Field>
            ) : (
              <Field label="Existencias">
                <Text style={[styles.hint, styles.stockText]}>
                  Quedan {sale.available}. Se cambian en la ficha, sin entrar a editar.
                </Text>
              </Field>
            )}
          </View>
        </View>
      ) : null}
      {expanded ? (
        <View style={styles.fields}>
          {single ? null : (
            <Field label="Nombre de la variante">
              <TextInput
                accessibilityLabel={`Nombre de la variante ${name}`}
                value={shown.title}
                onChangeText={(title) => onDraft({ ...shown, title })}
                editable={!disabled}
                maxLength={200}
                placeholder="Nombre de la variante"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          )}
          <Field label="SKU">
            <TextInput
              accessibilityLabel={`SKU de la variante ${name}`}
              value={shown.sku}
              onChangeText={(sku) => onDraft({ ...shown, sku })}
              editable={!disabled}
              maxLength={100}
              autoCapitalize="characters"
              placeholder="Sin SKU"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
          </Field>
        </View>
      ) : null}
    </View>
  );
}

function UnitsButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "minus" | "plus";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.unitsButton, (pressed || disabled) && styles.dim]}
    >
      <Icon name={icon} size={20} color={theme.action} />
    </Pressable>
  );
}

function AddVariant({
  item,
  added,
  open,
  disabled,
  onOpen,
  onAdd,
}: {
  item: SellerProduct;
  added: NewVariant[];
  open: boolean;
  disabled: boolean;
  onOpen: (open: boolean) => void;
  onAdd: (variant: NewVariant) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<SellerVariant[]>([]);
  const [baseAxes, setAxes] = useState<VariantAxis[]>([]);
  const [lists, setLists] = useState<ReturnType<typeof sizeChoices>>([]);
  const [listId, setListId] = useState("");
  const selectedList = lists.find((l) => l.id === listId);
  const axes = selectedList
    ? baseAxes.map((a) => (a.title === "Talla" ? { ...a, values: selectedList.values } : a))
    : baseAxes;
  const needsList = lists.length > 0 && !selectedList;
  const full =
    axes.length > 0 && !needsList && !remainingValues(axes, 0, {}, existing, added).length;
  const [options, setOptions] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [sku, setSku] = useState("");

  async function begin() {
    setLoading(true);
    setError("");
    try {
      const [{ variants = [] }, { product_attributes: lists = [] }] = await Promise.all([
        request<{ variants?: SellerVariant[] }>(
          `/vendor/products/${item.id}/variants?limit=100&fields=id,title,sku,options.value,options.option.title`,
        ),
        // Every size of the list, not only the ones already on sale (AG-203).
        request<{ product_attributes?: Attribute[] }>(
          `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        ),
      ]);
      const found = withListedValues(
        deriveVariantAxes(variants),
        lists
          .filter((list) => list.is_variant_axis && list.is_active !== false && isGlobal(list))
          .map((list) => ({
            title: list.name,
            values: activeValues(list).map(({ name }) => name),
          })),
      );
      if (!found.length && !(canAddDefaultVariant(variants) && !added.length)) {
        setError(
          "Este producto se creó sin tallas ni colores, así que tiene una sola variante. Para venderlo por tallas, crea un producto nuevo y elígelas allí.",
        );
        return;
      }
      const size = found.find((a) => a.title === "Talla");
      const choices = size
        ? sizeChoices(
            size.values,
            lists
              .filter((l) => isSizeAttribute(l) && l.is_variant_axis && l.is_active !== false)
              .map((l) => ({ id: l.id, name: l.name, values: activeValues(l).map((v) => v.name) })),
          )
        : [];
      const previous = added.find((v) => v.sizeListId)?.sizeListId;
      setLists(previous ? choices.filter((l) => l.id === previous) : choices);
      setListId(previous ?? (choices.length === 1 ? choices[0].id : ""));
      setExisting(variants);
      setAxes(found);
      setOptions({});
      setTitle("");
      setSku("");
      onOpen(true);
    } catch (cause) {
      setError(explainError(cause, "No se pudieron consultar las opciones del producto."));
    } finally {
      setLoading(false);
    }
  }

  function add() {
    if (needsList) return setError("Elige el tipo de talla.");
    if (axes.some((axis) => !options[axis.title]))
      return setError("Elige un valor para cada opción.");
    // The options name the variant; a product without them needs one typed.
    const name = axes.length ? axes.map((axis) => options[axis.title]).join(" / ") : title.trim();
    if (!name) return setError("El nombre de la variante no puede quedar vacío.");
    const repeated =
      hasVariantCombination(existing, options) ||
      added.some((variant) => JSON.stringify(variant.options) === JSON.stringify(options));
    if (axes.length && repeated)
      return setError("Ya existe una variante con esa combinación de opciones.");
    setError("");
    onAdd({
      title: name,
      ...(selectedList ? { sizeListId: selectedList.id } : {}),
      ...(sku.trim() ? { sku: sku.trim() } : {}),
      ...(axes.length ? { options } : {}),
    });
    onOpen(false);
  }

  const blocked =
    disabled || loading || (open && (needsList || full || axes.some((a) => !options[a.title])));
  return (
    <View style={styles.fields}>
      {open ? (
        <>
          {lists.length ? (
            <Field label="Tipo de talla">
              <PillGroup
                accessibilityLabel="Tipo de talla"
                value={listId || null}
                options={lists.map((l) => ({ label: l.name, value: l.id }))}
                onChange={(value) => {
                  setListId(value);
                  setOptions({});
                  setError("");
                }}
              />
            </Field>
          ) : null}
          {full ? (
            <Text style={styles.hint}>Ya añadiste todas las combinaciones disponibles.</Text>
          ) : null}
          {!needsList && !full
            ? axes.map((axis, index) => {
                const values = remainingValues(axes, index, options, existing, added);
                if (!values.length) return null;
                return (
                  <Field key={axis.title} label={axis.title}>
                    <PillGroup
                      accessibilityLabel={axis.title}
                      value={options[axis.title] ?? null}
                      options={values.map((value) => ({ value, label: value }))}
                      onChange={(value) => {
                        setError("");
                        setOptions(
                          Object.fromEntries(
                            axes
                              .slice(0, index + 1)
                              .map((a) => [
                                a.title,
                                a.title === axis.title ? value : options[a.title],
                              ]),
                          ),
                        );
                      }}
                    />
                  </Field>
                );
              })
            : null}
          {axes.length ? null : (
            <Field label="Nombre de la variante">
              <TextInput
                accessibilityLabel="Nombre de la nueva variante"
                value={title}
                onChangeText={setTitle}
                maxLength={200}
                placeholder="Nombre de la variante"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          )}
          {!needsList && !full ? (
            <>
              <Field label="SKU (opcional)">
                <TextInput
                  accessibilityLabel="SKU de la nueva variante"
                  value={sku}
                  onChangeText={setSku}
                  maxLength={100}
                  autoCapitalize="characters"
                  placeholder="Sin SKU"
                  placeholderTextColor={theme.placeholderText}
                  style={styles.input}
                />
              </Field>
              <Text style={styles.hint}>
                Al guardar podrás asignar precio y existencias cuando la variante esté disponible.
              </Text>
            </>
          ) : null}
        </>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.inlineActions}>
        {open ? (
          <Pressable
            onPress={() => {
              setError("");
              onOpen(false);
            }}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.hint}>Cancelar</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => (open ? add() : void begin())}
          disabled={blocked}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked, busy: loading }}
          style={({ pressed }) => [styles.textAction, (pressed || blocked) && styles.dim]}
        >
          <Icon name="plus" size={18} color={theme.action} />
          <Text style={styles.link}>
            {loading ? "Cargando opciones…" : open ? "Añadir a la lista" : "Añadir variante"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Same heading for every block of the sheet, in both modes. */
export function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  const styles = createStyles(useBusinessTheme());
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const styles = createStyles(useBusinessTheme());
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function IconAction({
  icon,
  label,
  color,
  disabled,
  expanded,
  onPress,
}: {
  icon: IconName;
  label: string;
  color: string;
  disabled?: boolean;
  expanded?: boolean;
  onPress: () => void;
}) {
  const styles = createStyles(useBusinessTheme());
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, expanded }}
      style={({ pressed }) => [styles.iconAction, (pressed || disabled) && styles.dim]}
    >
      <Icon name={icon} size={20} color={color} />
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    sheet: { gap: 16 },
    pager: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 8,
    },
    section: {
      gap: 8,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    sectionTitle: { color: theme.text, fontSize: 17, fontWeight: "700" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    pending: {
      flexDirection: "row",
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.warningSoft,
    },
    field: { gap: 6 },
    fields: { gap: 12 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: theme.field,
    description: { minHeight: 112 },
    variant: { gap: 8 },
    row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 4 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    saleInfo: { alignItems: "flex-end" },
    saleFields: { flexDirection: "row", gap: 12, paddingBottom: 8 },
    stockText: { minHeight: 44, paddingTop: 4 },
    units: { flexDirection: "row", alignItems: "center", gap: 8 },
    unitsButton: {
      width: 44,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
      justifyContent: "center",
    },
    unitsInput: { width: 72, textAlign: "center" },
    removed: { color: theme.muted, textDecorationLine: "line-through" },
    iconAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    inlineActions: { flexDirection: "row", alignItems: "center", gap: 20 },
    textAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    dim: { opacity: 0.5 },
    // The sheet lays its footer out in a row: without flex the buttons get no width.
    footer: { flex: 1, gap: 10 },
    footerActions: { flexDirection: "row", gap: 10 },
  });
