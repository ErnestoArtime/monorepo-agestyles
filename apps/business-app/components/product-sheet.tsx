import { ProductWritingHelp, type AiStatus } from "./product-writing-help";
import type { ProductCopyTone } from "@agestyles/domain/product-copy";
import { type Brand, BrandPicker, useBrands } from "./brand-picker";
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
  useMemo,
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
import { useRouter } from "expo-router";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useBackCloses } from "../hooks/use-back-closes";
import { useUnloadGuard } from "../hooks/use-leave-guard";
import { useNotice } from "../hooks/use-notice";
import { VariantChips } from "./new-variants";
import { useVariantAxes } from "../hooks/use-variant-axes";
import type { OfferPrice } from "../lib/offer-skus";
import {
  addedProblem,
  addedRows,
  costProblem,
  costRows,
  hasEdits,
  isDefaultVariant,
  priceText,
  productEditBody,
  profit,
  saleProblem,
  saleRows,
  stockWithPrice,
  type NewVariant,
  type SaleDraft,
  type SellerProduct,
  type SellerVariant,
  type VariantCost,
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
  chooseValue,
  hasVariantCombination,
  selectedSizeVariants,
  optionsName,
  remainingValues,
  sortVariants,
  variantTitle,
} from "../lib/variant-options";
import { CategoryPicker, categoryPath, type CategoryNode } from "./category-picker";
import { useFirstEntry } from "./first-entry";
import { ProductDiscounts } from "./product-discounts";
import { GestureHandlerRootView } from "react-native-gesture-handler";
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
  openId: first,
  prices,
  startEditing,
  onClose,
  ...page
}: Props) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const reduced = useReducedMotion();
  // Keep swipes local: switching pages must not re-render the catalog under the sheet.
  const [openId, onMove] = useState(first);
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
  const positions = useMemo(() => new Map(items.map(({ id }, index) => [id, index])), [items]);
  const index = positions.get(openId) ?? positions.get(first) ?? -1;
  const item = items[index];
  // Retain full paging offsets without mounting a native view per catalog entry.
  const firstPage = Math.max(0, index - 1);
  const endPage = Math.min(items.length, index + 2);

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
  useBackCloses(leave);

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
        {/* The native sheet is its own Android window, so it needs its own gesture root. */}
        <GestureHandlerRootView style={styles.flex}>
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
            {firstPage > 0 && <View style={{ width: firstPage * width }} />}
            {width
              ? items.slice(firstPage, endPage).map((product, localIndex) => {
                  const at = firstPage + localIndex;
                  const active = at === index;
                  return (
                    <View
                      key={product.id}
                      // Out of sight, but not of the keyboard nor of a screen reader.
                      aria-hidden={!active}
                      // Nothing can be written in a product that is not the one of the title.
                      pointerEvents={active ? "auto" : "none"}
                      ref={(node) => setInert(node, !active)}
                      // Keep the footer inside the pager when the keyboard shrinks the viewport.
                      style={{ width, height: "100%" }}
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
            {endPage < items.length && <View style={{ width: (items.length - endPage) * width }} />}
          </ScrollView>
        </GestureHandlerRootView>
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
  category?: { id: string; name: string } | null;
  archived?: boolean;
  /** With their real size and colour, which the title may not say (AG-249). */
  variants?: { id: string; title?: string; sku?: string | null; options: Record<string, string> }[];
  /** Only for who runs the store. */
  costs?: VariantCost[];
};
type ProductAction = "hide" | "archive" | "unarchive" | "delete";
const ACTION_DONE: Record<ProductAction, string> = {
  hide: "Oculto. Ya no se ve en la Tienda; sus pedidos siguen igual.",
  archive: "Archivado. Lo encuentras en Productos, con el filtro «Archivados».",
  unarchive: "Recuperado como borrador. Publícalo cuando quieras.",
  delete: "Producto eliminado.",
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
  const router = useRouter();
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [pending, setPending] = useState(false);
  /** With changes in review only what is the store's own is edited: prices and costs. */
  const full = editing && !pending;
  const [notice, setNotice] = useNotice();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);

  const [title, setTitle] = useState(item.title ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [media, setMedia] = useState<ProductMediaUpdate>({});
  const [mediaBusy, setMediaBusy] = useState(false);
  const [tone, setTone] = useState<ProductCopyTone>("commercial");
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const busyEditing = mediaBusy || !!aiBusy;
  useEffect(() => {
    setAi(null);
    if (!full) return;
    let current = true;
    request<AiStatus>("/vendor/agestyles/ai-studio")
      .then((status) => {
        if (current) setAi(status);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [full, item.id, request]);
  function consumeUse() {
    setAi((a) => (a ? { ...a, used: a.used + 1 } : null));
  }
  const hasUses = !!ai?.allowed && ai.used < ai.limit;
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

  const [costs, setCosts] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  /** The action waiting for its question, or `sold` when deleting was refused. */
  const [asking, setAsking] = useState<"delete" | "sold" | "withdraw" | null>(null);
  const optionsOf = new Map((details?.variants ?? []).map((row) => [row.id, row.options]));
  const variants = sortVariants(item.variants ?? [], optionsOf);
  const colors = [
    ...new Set(
      [...optionsOf.values()].flatMap((options) =>
        Object.entries(options).flatMap(([axis, value]) =>
          /^colou?r$/i.test(axis) ? [value] : [],
        ),
      ),
    ),
  ];
  const published = item.status === "published";
  const archived = details?.archived === true;
  const currentCategory = details?.category ?? item.categories?.[0] ?? null;
  const changedCategory = !!categoryId && categoryId !== currentCategory?.id;
  const sizeListId = [...added, ...Object.values(drafts)].find((row) => row.sizeListId)?.sizeListId;
  /** The only one of a product created without sizes: it takes one when others are added. */
  const bareVariant =
    variants.length === 1 && !Object.keys(optionsOf.get(variants[0].id) ?? {}).length
      ? variants[0]
      : undefined;
  const brands = useBrands(editing && directEdit);
  const [currentBrand, setCurrentBrand] = useState<Brand | null>(null);
  const [brand, setBrand] = useState<Brand | null | undefined>();
  const brandName = (brand === undefined ? currentBrand : brand)?.name ?? "";
  const categoryName =
    categoryPath(categories, categoryId ?? currentCategory?.id ?? "") ||
    currentCategory?.name ||
    "";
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
    costs,
  };
  /** What is added is applied on saving, so it can already have its price. */
  const atOnce = directEdit || item.status?.toLowerCase() === "draft";
  const known = sale ?? undefined;
  const dirty =
    changedBrand || changedCategory || hasEdits(item, edit, known, details?.costs) || adding;
  const movements = canStock && !editing ? stockChanges(sale ?? [], stockDrafts) : [];
  const adjusting = movements.length > 0 || unsure !== null;
  const entry = useFirstEntry(saving || publishing || adjusting || reading !== "ready", () => {
    setNotice("Primera entrada registrada.");
    setReading("loading");
    setRevision((count) => count + 1);
    onApplied();
  });
  const counting = adjusting || entry.active;
  useUnloadGuard(active && (editing ? dirty : adjusting || entry.dirty));
  /** A save that failed may have left part of it done: the list is read again on leaving. */
  const unfinished = useRef(false);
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
        setPending(result.pending === true);
      })
      .catch(() => {
        if (current) setReading("failed");
      });
    return () => {
      current = false;
    };
  }, [item.id, request, revision]);

  useEffect(() => {
    if (!editing || categories.length) return;
    let current = true;
    request<{ product_categories?: (CategoryNode & { is_active?: boolean })[] }>(
      "/vendor/product-categories?limit=500&fields=id,name,parent_category_id,is_active",
    )
      .then(({ product_categories = [] }) => {
        if (current) setCategories(product_categories.filter((row) => row.is_active !== false));
      })
      // Without the list the category is only shown.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [editing, categories.length, request]);

  useEffect(() => {
    if (active) onHold(editing ? "editing" : counting ? "stock" : null);
  }, [active, editing, counting, onHold]);
  useEffect(() => {
    if (active && reading !== "loading") onReady();
    // It only announces that the neighbours may start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reading]);
  // A mistake that is being corrected is no longer one.
  useEffect(() => {
    setError("");
  }, [title, drafts, saleDrafts, costs, added, removed, adding]);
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
    setCosts({});
    setCategoryId(null);
    setStockDrafts({});
    setNotice("");
    setError("");
    setEditing(true);
  }

  useEffect(() => {
    if (!active) return;
    editor.current = {
      busy: saving || busyEditing || entry.busy,
      dirty: editing ? dirty : adjusting || entry.dirty,
      discard: () => {
        entry.cancel();
        dropStock();
        setEditing(false);
        if (unfinished.current) {
          unfinished.current = false;
          setRevision((count) => count + 1);
          onApplied();
        }
      },
    };
  });

  async function save() {
    if (submitting.current || busyEditing) return;
    setError("");
    if (brands.adding) return;
    if (!title.trim()) return setError("El nombre del producto no puede quedar vacío.");
    if (adding) return setError("Añade la selección a la lista o cancélala antes de guardar.");
    if (variants.some(({ id }) => drafts[id] && !drafts[id].title.trim()))
      return setError("El nombre de la variante no puede quedar vacío.");
    const problem =
      saleProblem(saleRows(item, edit, known)) ??
      addedProblem(added) ??
      costProblem(costRows(item, edit, details?.costs));
    if (problem) return setError(problem);
    if (!dirty) return setEditing(false);
    submitting.current = true;
    setSaving(true);
    try {
      type Saved = { status: "pending" | "applied" | null; pending_sales?: number };
      const path = `/vendor/agestyles/products/${item.id}/changes`;
      const { status, pending_sales = 0 } = await request<Saved>(path, "POST", {
        ...productEditBody(
          item,
          // The characteristics are the ones of the category being left.
          changedCategory ? { ...edit, specifications: undefined } : edit,
          known,
          details?.costs,
        ),
        ...(changedCategory ? { category_id: categoryId } : {}),
        ...(changedBrand ? { brand_value_id: brand?.id ?? null } : {}),
      });
      // With many new variants the prices take several turns; each one goes on where the other ended.
      for (let left = pending_sales; left;) {
        const again = { variants: { add: addedRows(added) } };
        const next = (await request<Saved>(path, "POST", again)).pending_sales ?? 0;
        if (next >= left) throw new Error("prices do not advance");
        left = next;
      }
      unfinished.current = false;
      if (brand !== undefined) setCurrentBrand(brand);
      setBrand(undefined);
      if (status) setPending(status === "pending");
      setNotice(
        status === "pending"
          ? "Cambios enviados. AgeStyles los revisará; hasta entonces se ve la ficha actual. Los precios ya están guardados."
          : changedCategory
            ? "Cambios guardados. Revisa las características: dependen de la categoría."
            : "Cambios guardados.",
      );
      setEditing(false);
      setRevision((count) => count + 1);
      if (status !== "pending" || saleRows(item, edit, known).length) onApplied();
    } catch (cause) {
      unfinished.current = true;
      const text = cause instanceof Error ? cause.message : "";
      setError(
        /en revisión/i.test(text)
          ? "Este producto ya tiene cambios en revisión. Podrás enviar otros cuando AgeStyles los revise."
          : /obligatoria|required/i.test(text)
            ? "Faltan características obligatorias."
            : /^(El SKU «|Tiene \d|Ya hay una variante|No se puede retirar|Escribe también)|almacén|WhatsApp|lista de tallas|talla o color|Te costó|categoría/.test(
                  text,
                )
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

  async function act(action: ProductAction) {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setAsking(null);
    try {
      await request(`/vendor/agestyles/products/${item.id}/changes`, "POST", { action });
      setNotice(ACTION_DONE[action]);
      onApplied();
      if (action === "delete") return onLeave();
      setRevision((count) => count + 1);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      if (action === "delete" && /Archívalo/.test(text)) setAsking("sold");
      else
        setNotice(
          /^(Tiene \d|Otra tienda|Solo el propietario|Este producto)/.test(text)
            ? `No se pudo: ${text.charAt(0).toLowerCase()}${text.slice(1)}`
            : `No se pudo completar. ${explainError(cause, "Inténtalo de nuevo.")}`,
        );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function withdraw() {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setAsking(null);
    try {
      const { withdrawn } = await request<{ withdrawn: boolean }>(
        `/vendor/agestyles/products/${item.id}/changes`,
        "POST",
        { action: "withdraw_request" },
      );
      setPending(false);
      setNotice(
        withdrawn
          ? "Solicitud retirada. La ficha sigue como estaba y ya puedes editarla."
          : "No quedaba nada que retirar: AgeStyles ya había decidido.",
      );
      setRevision((count) => count + 1);
      if (!withdrawn) onApplied();
    } catch (cause) {
      setNotice(`No se pudo retirar. ${explainError(cause, "Inténtalo de nuevo.")}`);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const units = (sale ?? []).reduce((sum, row) => sum + Math.max(0, row.available ?? 0), 0);
  function openHistory(variant: SellerVariant, inventory_item_id: string) {
    const name = isDefaultVariant(variant)
      ? ""
      : optionsName(variant.title, optionsOf.get(variant.id));
    onLeave();
    router.push({
      pathname: "/movements",
      params: { inventory_item_id, title: [item.title, name].filter(Boolean).join(" · ") },
    });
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
                disabled={saving || brands.adding || busyEditing}
                onPress={onLeave}
              />
              <Button
                title="Guardar cambios"
                loading={saving}
                disabled={busyEditing || brands.adding || !dirty}
                onPress={() => void save()}
                style={styles.flex}
              />
            </View>
          </View>
        ) : entry.active ? (
          <View style={styles.footer}>
            {entry.error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {entry.error}
              </Text>
            ) : null}
            {entry.actions ?? <Text style={styles.hint}>Consultando almacenes…</Text>}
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
        ) : canEdit && (!pending || canSell) ? (
          <Button
            title={pending ? "Editar precios" : "Editar producto"}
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
          label={archived ? "Archivado" : productStatusLabel(item.status)}
          tone={
            archived ? "neutral" : (STATUS_TONE[(item.status ?? "").toLowerCase()] ?? "neutral")
          }
        />
        {editing ? (
          <Text style={styles.hint}>
            {pending
              ? "Los precios se guardan al momento. Lo demás espera la revisión de AgeStyles."
              : published && !directEdit
                ? "AgeStyles revisa el nombre, las fotos y las variantes antes de publicarlos. Los precios de tu tienda se guardan al momento."
                : "Los cambios se aplican al guardar."}
          </Text>
        ) : pending ? (
          <View style={styles.pending}>
            <Icon name="info" size={18} color={theme.warning} />
            <Text style={[styles.text, styles.flex]}>
              Hay cambios en revisión. Mientras tanto puedes cambiar los precios y las existencias.
              Para corregir lo que enviaste, retira la solicitud.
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
        {pending && !editing && canEdit ? (
          <Button
            title="Retirar la solicitud"
            variant="secondary"
            disabled={saving || counting}
            onPress={() => setAsking("withdraw")}
          />
        ) : null}
        {notice && !editing ? (
          <Text accessibilityRole="alert" style={styles.hint}>
            {notice}
          </Text>
        ) : null}

        {!editing && !counting && canEdit && canSell && sale && variants.length && !priced ? (
          <View style={styles.pending}>
            <Icon name="info" size={18} color={theme.warning} />
            <Text style={[styles.text, styles.flex]}>
              Aún no se vende: pulsa «{pending ? "Editar precios" : "Editar producto"}» y pon el
              precio y las existencias.
            </Text>
          </View>
        ) : null}
        {!editing &&
        item.status === "draft" &&
        !archived &&
        canManage &&
        directEdit &&
        !pending &&
        priced ? (
          <Button
            title="Publicar en la Tienda"
            disabled={counting}
            loading={publishing}
            onPress={() => void publish()}
          />
        ) : null}

        <ProductPhotoEditor
          key={full ? "edit" : "view"}
          id={item.id}
          preview={!full}
          loaded={part("media")}
          colors={colors}
          thumbnail={item.thumbnail}
          limit={photoLimit}
          disabled={!full || saving || !!aiBusy}
          canCutout={hasUses && !!ai?.remove_background}
          canStudio={hasUses && !!ai?.remove_background && !!ai.studio_photo}
          consumeUse={consumeUse}
          onChange={setMedia}
          onBusy={setMediaBusy}
          onEdit={
            !editing && !counting && canEdit && !pending && reading !== "loading"
              ? begin
              : undefined
          }
        />

        <SheetSection title="Información">
          {currentBrand && (!full || !directEdit) ? (
            <Text style={styles.text}>Marca · {currentBrand.name}</Text>
          ) : null}
          {!full || !categories.length ? (
            <Text style={currentCategory ? styles.text : styles.hint}>
              {currentCategory
                ? `Categoría · ${categoryPath(categories, currentCategory.id) || currentCategory.name}`
                : "Sin categoría."}
            </Text>
          ) : null}
          {full ? (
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
              {categories.length ? (
                <View pointerEvents={saving ? "none" : "auto"} style={styles.field}>
                  <CategoryPicker
                    label="Categoría"
                    categories={categories}
                    value={categoryId ?? currentCategory?.id ?? null}
                    onChange={setCategoryId}
                  />
                  {changedCategory ? (
                    <Text style={styles.hint}>
                      Las características dependen de la categoría: al guardar solo quedan las que
                      también tenga la nueva, y podrás rellenar el resto.
                    </Text>
                  ) : null}
                </View>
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
              <ProductWritingHelp
                title={title}
                description={description}
                brand={brandName}
                category={categoryName}
                cover={
                  media.thumbnail !== undefined
                    ? media.thumbnail
                    : (details?.media?.thumbnail ?? item.thumbnail)
                }
                tone={tone}
                setTone={setTone}
                setTitle={setTitle}
                setDescription={setDescription}
                ai={ai}
                setAi={setAi}
                aiBusy={aiBusy}
                setAiBusy={setAiBusy}
                disabled={saving || mediaBusy || aiBusy === "specs"}
              />
              {ai?.allowed && !hasUses ? (
                <Text style={styles.hint}>Has agotado los usos de IA de este mes.</Text>
              ) : null}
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
              productId={item.id}
              options={optionsOf.get(variant.id)}
              others={[
                ...added,
                ...Object.entries(drafts).flatMap(([id, draft]) =>
                  id !== variant.id && draft.options && !removed.includes(id)
                    ? [{ options: draft.options }]
                    : [],
                ),
              ]}
              retired={removed}
              sizeListId={sizeListId}
              last={variants.length - removed.length + added.length <= 1}
              direct={directEdit || !published}
              cost={details?.costs?.find((row) => row.variant_id === variant.id)?.amount ?? null}
              costDraft={
                details?.costs
                  ? (costs[variant.id] ??
                    priceText(details.costs.find((row) => row.variant_id === variant.id)?.amount))
                  : undefined
              }
              onCost={(cost) => setCosts((all) => ({ ...all, [variant.id]: cost }))}
              onHistory={
                canStock ? (inventoryItemId) => openHistory(variant, inventoryItemId) : undefined
              }
              editing={editing}
              draft={drafts[variant.id]}
              removed={editing && removed.includes(variant.id)}
              canRemove={canManage}
              onlyPrices={pending}
              entryField={entry.field}
              disabled={saving || entry.active}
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
                <View key={`${variant.title}-${index}`} style={styles.variant}>
                  <View style={styles.row}>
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
                      onPress={() => {
                        setAdded((all) => all.filter((_, i) => i !== index));
                        // Without new sizes the only variant goes back to having none.
                        if (added.length === 1 && bareVariant)
                          setDrafts((all) => {
                            const draft = all[bareVariant.id];
                            if (!draft?.options) return all;
                            const { options: _options, sizeListId: _list, ...rest } = draft;
                            return { ...all, [bareVariant.id]: rest };
                          });
                      }}
                    />
                  </View>
                  {canSell && atOnce ? (
                    <View style={styles.saleFields}>
                      {(
                        [
                          ["price", "Precio (USD)", "0,00"],
                          ["stock", "Existencias", "0"],
                        ] as const
                      ).map(([key, label, placeholder]) => (
                        <View key={key} style={styles.flex}>
                          <Field label={label}>
                            <TextInput
                              accessibilityLabel={`${label} de ${variant.title}`}
                              value={variant[key] ?? ""}
                              onChangeText={(text) =>
                                setAdded((all) =>
                                  all.map((row, i) =>
                                    i === index ? { ...row, [key]: text } : row,
                                  ),
                                )
                              }
                              editable={!saving}
                              keyboardType={key === "price" ? "decimal-pad" : "number-pad"}
                              inputMode={key === "price" ? "decimal" : "numeric"}
                              placeholder={placeholder}
                              placeholderTextColor={theme.placeholderText}
                              style={styles.input}
                            />
                          </Field>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ))
            : null}
          {full ? (
            <AddVariant
              item={item}
              added={added}
              sizeListId={sizeListId}
              open={adding}
              disabled={saving}
              onOpen={setAdding}
              direct={directEdit || !published}
              priced={canSell && atOnce}
              removed={removed}
              ownSize={bareVariant ? drafts[bareVariant.id]?.options : undefined}
              onAdd={(rows, own) => {
                setAdded((all) => [...all, ...rows]);
                if (own && bareVariant)
                  setDrafts((all) => ({
                    ...all,
                    [bareVariant.id]: {
                      ...(all[bareVariant.id] ?? {
                        title: bareVariant.title ?? "",
                        sku: bareVariant.sku ?? "",
                      }),
                      options: own,
                      sizeListId: rows[0].sizeListId,
                    },
                  }));
              }}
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

        {changedCategory ? null : (
          <ProductSpecifications
            key={full ? "edit-specs" : "view-specs"}
            productId={item.id}
            loaded={part("specifications")}
            editing={full}
            disabled={saving || busyEditing}
            canSuggest={hasUses && !!ai?.describe && !!title.trim()}
            draft={{
              title,
              description,
              brand: brandName,
              category: categoryName,
              category_id: currentCategory?.id,
            }}
            onSuggesting={(busy) => {
              setAiBusy(busy ? "specs" : null);
              if (!busy) consumeUse();
            }}
            onChange={setSpecifications}
          />
        )}

        {!editing && published ? (
          <ProductShare product={item} price={price} onNotice={setNotice} />
        ) : null}

        {!editing && canEdit && reading === "ready" ? (
          <SheetSection title="Este producto">
            <SheetAction
              icon="layout"
              label="Duplicar"
              hint="Abre uno nuevo con sus fotos y textos, sin unidades ni SKU."
              disabled={saving || counting}
              onPress={() => {
                onLeave();
                router.push({ pathname: "/product-new", params: { copy: item.id } });
              }}
            />
            {directEdit && canManage ? (
              <>
                {published ? (
                  <SheetAction
                    icon="eyeOff"
                    label="Ocultar de la Tienda"
                    hint="Pasa a borrador. Los pedidos que ya tiene siguen adelante."
                    disabled={saving || counting}
                    onPress={() => void act("hide")}
                  />
                ) : null}
                {archived ? (
                  <SheetAction
                    icon="history"
                    label="Recuperar"
                    hint="Vuelve a tus borradores."
                    disabled={saving || counting}
                    onPress={() => void act("unarchive")}
                  />
                ) : published || item.status === "draft" ? (
                  <SheetAction
                    icon="boxes"
                    label="Archivar"
                    hint="Para lo que ya no vendes: sale de tus listas y conserva su historial."
                    disabled={saving || counting}
                    onPress={() => void act("archive")}
                  />
                ) : null}
                <SheetAction
                  icon="trash"
                  label="Eliminar"
                  hint="Solo si nunca se ha vendido."
                  danger
                  disabled={saving || counting}
                  onPress={() => setAsking("delete")}
                />
              </>
            ) : null}
          </SheetSection>
        ) : null}
      </Reveal>
      <ConfirmDialog
        visible={asking === "delete"}
        tone="danger"
        title="¿Eliminar este producto?"
        message={`Se borran «${item.title}», sus fotos y sus precios${
          units ? `, y se pierden ${units === 1 ? "1 unidad" : `${units} unidades`}` : ""
        }. No se puede deshacer.`}
        primary={{ label: "Eliminar", onPress: () => void act("delete") }}
        secondary={{ label: "Cancelar", onPress: () => setAsking(null) }}
        onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        visible={asking === "withdraw"}
        tone="warning"
        title="¿Retirar la solicitud?"
        message="AgeStyles no revisará los cambios que enviaste y no se aplicarán. La ficha se queda como está ahora."
        primary={{ label: "Retirar", onPress: () => void withdraw() }}
        secondary={{ label: "Cancelar", onPress: () => setAsking(null) }}
        onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        visible={asking === "sold"}
        tone="info"
        title="No se puede eliminar"
        message="Este producto ya se vendió y su historial se conserva. Archívalo: deja de verse y lo recuperas cuando quieras."
        primary={{ label: "Archivar", onPress: () => void act("archive") }}
        secondary={{ label: "Cancelar", onPress: () => setAsking(null) }}
        onClose={() => setAsking(null)}
      />
    </SheetBody>
  );
}

function VariantRow({
  variant,
  productId,
  options,
  others,
  retired,
  sizeListId,
  last,
  direct,
  cost,
  costDraft,
  onCost,
  onHistory,
  editing,
  draft,
  removed,
  canRemove,
  onlyPrices,
  entryField,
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
  productId: string;
  /** Its real size and colour; absent while they come or from older API versions. */
  options?: Record<string, string>;
  /** The combinations other variants take in this same edit. */
  others: { options?: Record<string, string> }[];
  retired: string[];
  sizeListId?: string;
  /** The only one left: a product cannot stay without any. */
  last: boolean;
  /** The change is applied on saving, without a review. */
  direct: boolean;
  cost: number | null;
  /** Undefined for who must not see what things cost. */
  costDraft?: string;
  onCost: (cost: string) => void;
  onHistory?: (inventoryItemId: string) => void;
  editing: boolean;
  draft?: VariantDraft;
  removed: boolean;
  canRemove: boolean;
  /** The rest of the variant waits for a review. */
  onlyPrices: boolean;
  entryField: ReturnType<typeof useFirstEntry>["field"];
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
  const hasOptions = Object.keys(options ?? {}).length > 0 && !single;
  const name = single ? "Variante única" : optionsName(variant.title, hasOptions ? options : {});
  const [retiring, setRetiring] = useState(false);
  const reserved = sale?.reserved ?? 0;
  const left = Math.max(0, sale?.available ?? 0);
  const shown = draft ?? { title: variant.title ?? "", sku: variant.sku ?? "" };
  const expanded = editing && open && !removed;
  const typed = saleDraft ?? { price: priceText(sale?.price), stock: "" };
  const first = stockWithPrice(sale);
  const needsEntry = canStock && sale?.needs_entry === true;
  const earned = profit(editing ? typed.price : sale?.price, costDraft ?? null);
  return (
    <View style={styles.variant}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={[styles.rowTitle, removed && styles.removed]}>
            {editing && draft?.options
              ? optionsName(variant.title, draft.options)
              : editing && !single && !hasOptions
                ? shown.title || name
                : name}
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
                {sale.available > 0 ? unitsLeft(sale.available) : "Agotada"}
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
        ) : editing && !onlyPrices ? (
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
                onPress={() => setRetiring(true)}
              />
            ) : null}
          </>
        ) : null}
      </View>
      {!editing && needsEntry ? entryField({ variant_id: variant.id }, name) : null}
      {!editing && canStock && !needsEntry && sale?.stock_at && sale.available != null ? (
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
      {!editing && costDraft !== undefined && cost != null ? (
        <Text style={styles.hint}>
          Te costó {money(cost)}
          {earned ? ` · ${earnedText(earned)}` : ""}
        </Text>
      ) : null}
      {!editing && onHistory && !needsEntry && sale?.stock_at ? (
        <Pressable
          onPress={() => onHistory(sale.stock_at!.inventory_item_id)}
          disabled={disabled}
          accessibilityRole="link"
          accessibilityLabel={`Historial de ${name}`}
          style={styles.textAction}
        >
          <Text style={styles.link}>Historial</Text>
        </Pressable>
      ) : null}
      {!editing && canStock && !needsEntry && canSell && sale && sale.available == null ? (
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
                  {sale.needs_entry || sale.available == null
                    ? "Sin existencias registradas."
                    : `${unitsLeft(sale.available)}.`}{" "}
                  Se cambian en la ficha, sin entrar a editar.
                </Text>
              </Field>
            )}
          </View>
        </View>
      ) : null}
      {editing && costDraft !== undefined && !removed ? (
        <View style={styles.saleFields}>
          <View style={styles.flex}>
            <Field label="Te costó (USD, opcional)">
              <TextInput
                accessibilityLabel={`Lo que te costó ${name} en USD`}
                value={costDraft}
                onChangeText={onCost}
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
            <Field label="Ganancia">
              <Text
                style={[
                  styles.hint,
                  styles.stockText,
                  !!earned && earned.amount < 0 && { color: theme.error },
                ]}
              >
                {earned ? earnedText(earned) : "Se calcula con el precio. Solo la ves tú."}
              </Text>
            </Field>
          </View>
        </View>
      ) : null}
      {expanded ? (
        <View style={styles.fields}>
          {single ? null : hasOptions ? (
            <VariantOptions
              productId={productId}
              variant={variant}
              options={draft?.options ?? options!}
              others={others}
              retired={retired}
              sizeListId={sizeListId}
              reserved={reserved}
              disabled={disabled}
              onChange={(next, list) =>
                onDraft({
                  ...shown,
                  // Choosing the one it had also mends a title that said another.
                  options:
                    !next || (sameOptions(next, options!) && variant.title === name)
                      ? undefined
                      : next,
                  sizeListId: list,
                })
              }
            />
          ) : (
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
      <ConfirmDialog
        visible={retiring}
        tone={last || reserved ? "warning" : "danger"}
        title={last || reserved ? `«${name}» no se puede retirar` : `¿Retirar «${name}»?`}
        message={
          last
            ? "Es la última variante del producto. Si ya no lo vendes, ocúltalo o archívalo al final de su ficha."
            : reserved
              ? `Tiene ${unitsCount(reserved)} en pedidos abiertos. Complétalos o cancélalos y vuelve a intentarlo.`
              : `${
                  left
                    ? `Se ${left === 1 ? "pierde" : "pierden"} ${unitsCount(left)}, que ${left === 1 ? "queda anotada" : "quedan anotadas"} como baja en Movimientos. `
                    : ""
                }${
                  direct ? "Se retira al guardar" : "Se retira cuando AgeStyles lo revise"
                } y después no se puede deshacer.`
        }
        primary={
          last || reserved
            ? { label: "Entendido", onPress: () => setRetiring(false) }
            : {
                label: "Retirar",
                onPress: () => {
                  setRetiring(false);
                  onRemove(true);
                },
              }
        }
        secondary={
          last || reserved ? undefined : { label: "Cancelar", onPress: () => setRetiring(false) }
        }
        onClose={() => setRetiring(false)}
      />
    </View>
  );
}

const unitsLeft = (units: number) => (units === 1 ? "Queda 1" : `Quedan ${units}`);
const unitsCount = (units: number) => (units === 1 ? "1 unidad" : `${units} unidades`);
const earnedText = ({ amount, percent }: { amount: number; percent: number }) =>
  amount < 0 ? `Pierdes ${money(-amount)}` : `Ganas ${money(amount)} (${percent} %)`;
const sameOptions = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([axis, value]) => b[axis] === value);

/** «Cambiar talla/color»: the same variant with its price, units and SKU, under another option. */
function VariantOptions({
  productId,
  variant,
  options,
  others,
  retired,
  sizeListId,
  reserved,
  disabled,
  onChange,
}: {
  productId: string;
  variant: SellerVariant;
  options: Record<string, string>;
  others: { options?: Record<string, string> }[];
  retired: string[];
  sizeListId?: string;
  reserved: number;
  disabled: boolean;
  /** Null while some value is still to be chosen. */
  onChange: (options: Record<string, string> | null, sizeListId?: string) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const source = useVariantAxes(productId);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(options);
  const { axes, lists, listId, needsList } = source;
  const existing = source.existing.filter(({ id }) => id !== variant.id && !retired.includes(id));
  return (
    <View style={styles.fields}>
      {open ? (
        <>
          {lists.length > 1 ? (
            <Field label="Tipo de talla">
              <PillGroup
                accessibilityLabel="Tipo de talla"
                value={listId || null}
                options={lists.map((l) => ({ label: l.name, value: l.id }))}
                onChange={source.setListId}
              />
            </Field>
          ) : null}
          {needsList
            ? null
            : axes.map((axis, index) => (
                <Field key={axis.title} label={axis.title}>
                  <View pointerEvents={disabled ? "none" : "auto"}>
                    <PillGroup
                      accessibilityLabel={`${axis.title} de esta variante`}
                      value={chosen[axis.title] ?? null}
                      options={remainingValues(axes, index, chosen, existing, others).map(
                        (value) => ({ value, label: value }),
                      )}
                      onChange={(value) => {
                        const next = chooseValue(axes, chosen, index, value, existing, others);
                        setChosen(next);
                        const whole = axes.every(({ title }) => next[title]);
                        onChange(whole ? next : null, listId || undefined);
                      }}
                    />
                  </View>
                </Field>
              ))}
          <Text style={styles.hint}>
            {axes.every(({ title }) => chosen[title])
              ? "Conserva su precio, sus unidades, su SKU y su historial."
              : "Elige un valor para cada opción."}
          </Text>
          {reserved ? (
            <Text style={[styles.hint, { color: theme.warning }]}>
              {reserved === 1
                ? "Hay 1 unidad en un pedido abierto: ese pedido conserva la talla o el color con que se compró. Avisa a quien compró si no es la que vas a enviar."
                : `Hay ${reserved} unidades en pedidos abiertos: esos pedidos conservan la talla o el color con que se compraron. Avisa a quien compró si no es lo que vas a enviar.`}
            </Text>
          ) : null}
        </>
      ) : (
        <Pressable
          onPress={() => {
            setChosen(options);
            void source.load(sizeListId).then((found) => setOpen(!!found?.axes.length));
          }}
          disabled={disabled || source.loading}
          accessibilityRole="button"
          accessibilityState={{ busy: source.loading }}
          style={({ pressed }) => [styles.textAction, pressed && styles.dim]}
        >
          <Icon name="edit" size={18} color={theme.action} />
          <Text style={styles.link}>
            {source.loading ? "Cargando opciones…" : "Cambiar talla/color"}
          </Text>
        </Pressable>
      )}
      {source.error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {source.error}
        </Text>
      ) : null}
    </View>
  );
}

function SheetAction({
  icon,
  label,
  hint,
  danger,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  hint: string;
  danger?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const color = danger ? theme.error : theme.action;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.sheetAction, (pressed || disabled) && styles.dim]}
    >
      <Icon name={icon} size={20} color={color} />
      <View style={styles.flex}>
        <Text style={[styles.link, { color }]}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </Pressable>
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

const NO_SIZE = "sin-talla";

function AddVariant({
  item,
  added,
  sizeListId,
  open,
  disabled,
  direct,
  priced,
  removed,
  ownSize,
  onOpen,
  onAdd,
}: {
  item: SellerProduct;
  added: NewVariant[];
  /** The size list already chosen in this edit. */
  sizeListId?: string;
  open: boolean;
  disabled: boolean;
  onOpen: (open: boolean) => void;
  /** Saved at once: giving sizes to a product without them cannot wait for a review. */
  direct: boolean;
  /** Its price and units are typed in the list, before saving. */
  priced: boolean;
  removed: string[];
  /** The size already given in this edit to the only variant of a product without them. */
  ownSize?: Record<string, string>;
  onAdd: (rows: NewVariant[], own?: Record<string, string>) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const {
    loading,
    error,
    setError,
    existing,
    axes,
    unsized,
    lists,
    listId,
    setListId,
    needsList: noList,
    load,
  } = useVariantAxes(item.id);
  const [own, setOwn] = useState<Record<string, string>>({});
  /** A product without variants may also be sold in a single one. */
  const [plain, setPlain] = useState(false);
  const needsList = noList && !plain;
  const canBePlain = unsized && !existing.length && !added.length;
  const asksOwn = unsized && existing.length > 0 && !ownSize;
  const chosenOwn = ownSize ?? own;
  const taken = [...added, ...(Object.keys(chosenOwn).length ? [{ options: chosenOwn }] : [])];
  const full =
    axes.length > 0 && !needsList && !remainingValues(axes, 0, {}, existing, taken).length;
  const [options, setOptions] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [sku, setSku] = useState("");

  const [sizes, setSizes] = useState<string[]>([]);
  const [showSkus, setShowSkus] = useState(false);
  const [sizeSkus, setSizeSkus] = useState<Record<string, string>>({});
  const size = axes.find((axis) => unsized || /^(tallas?|sizes?)(\s|$)/i.test(axis.title));
  const fields = size ? [...axes.filter((axis) => axis !== size), size] : axes;
  const available = size
    ? remainingValues(fields, fields.length - 1, options, existing, taken)
    : [];
  const batch = size
    ? selectedSizeVariants(axes, size, available, options, sizes, sizeSkus, listId)
    : [];
  function resetSizes() {
    setSizes([]);
    setSizeSkus({});
    setShowSkus(false);
  }

  async function begin() {
    const found = await load(sizeListId);
    if (!found) return;
    const empty = canAddDefaultVariant(found.variants) && !added.length;
    if (!found.axes.length && !empty && !(found.sizes && direct)) {
      setError(
        found.sizes
          ? "Este producto se creó sin tallas. Solo el propietario o la administración de la tienda pueden dárselas."
          : "Este producto se creó sin tallas ni colores, así que tiene una sola variante. Para venderlo por tallas, usa «Duplicar» al final de su ficha y elígelas en la copia.",
      );
      return;
    }
    if (!found.axes.length && found.variants.some(({ id }) => removed.includes(id))) {
      setError("Deshaz la retirada de la variante que ya tenías: al añadir tallas dirás cuál es.");
      return;
    }
    setOptions({});
    resetSizes();
    setOwn({});
    setPlain(!found.axes.length && !found.sizes);
    setTitle("");
    setSku("");
    onOpen(true);
  }

  function add() {
    if (needsList) return setError("Elige el tipo de talla.");
    if (asksOwn && axes.some((axis) => !own[axis.title]))
      return setError("Elige qué talla es la que ya tenías.");
    if (added.length + (size ? batch.length : 1) > 50)
      return setError("Puedes añadir hasta 50 variantes por guardado.");
    if (size) {
      if (!batch.length) return setError("Elige al menos una talla disponible.");
      const codes = [...added, ...batch].flatMap((row) => (row.sku ? [row.sku.toUpperCase()] : []));
      if (new Set(codes).size !== codes.length)
        return setError("Usa un SKU distinto para cada variante.");
      setError("");
      onAdd(batch, asksOwn ? own : undefined);
      onOpen(false);
      return;
    }
    if (axes.some((axis) => !options[axis.title]))
      return setError("Elige un valor para cada opción.");
    // The options name the variant; a product without them needs one typed.
    const name = axes.length ? variantTitle(options) : title.trim();
    if (!name) return setError("El nombre de la variante no puede quedar vacío.");
    const repeated =
      hasVariantCombination(existing, options) ||
      taken.some((variant) => JSON.stringify(variant.options) === JSON.stringify(options));
    if (axes.length && repeated)
      return setError("Ya existe una variante con esa combinación de opciones.");
    setError("");
    onAdd(
      [
        {
          title: name,
          ...(listId ? { sizeListId: listId } : {}),
          ...(sku.trim() ? { sku: sku.trim() } : {}),
          ...(axes.length ? { options } : {}),
        },
      ],
      asksOwn ? own : undefined,
    );
    onOpen(false);
  }

  const blocked =
    disabled ||
    loading ||
    (open &&
      (needsList ||
        full ||
        (asksOwn && axes.some((a) => !own[a.title])) ||
        (size ? !batch.length : axes.some((a) => !options[a.title]))));
  return (
    <View style={styles.fields}>
      {open ? (
        <>
          {lists.length ? (
            <Field label="Tipo de talla">
              <PillGroup
                accessibilityLabel="Tipo de talla"
                value={plain ? NO_SIZE : listId || null}
                options={[
                  ...lists.map((l) => ({ label: l.name, value: l.id })),
                  ...(canBePlain ? [{ label: "Sin talla", value: NO_SIZE }] : []),
                ]}
                onChange={(value) => {
                  if (value === (plain ? NO_SIZE : listId)) return;
                  resetSizes();
                  setPlain(value === NO_SIZE);
                  setListId(value === NO_SIZE ? "" : value);
                  setOptions({});
                  setOwn({});
                  setError("");
                }}
              />
            </Field>
          ) : null}
          {full ? (
            <Text style={styles.hint}>Ya añadiste todas las combinaciones disponibles.</Text>
          ) : null}
          {asksOwn && !needsList
            ? axes.map((axis) => (
                <Field key={`own-${axis.title}`} label="¿Qué talla es la que ya tienes?">
                  <PillGroup
                    accessibilityLabel="Talla de la variante que ya tienes"
                    value={own[axis.title] ?? null}
                    options={axis.values.map((value) => ({ value, label: value }))}
                    onChange={(value) => {
                      setError("");
                      setOwn({ [axis.title]: value });
                      setSizes((current) => current.filter((t) => t !== value));
                    }}
                  />
                  <Text style={styles.hint}>
                    Conserva su precio, sus unidades, su SKU y su historial.
                  </Text>
                </Field>
              ))
            : null}
          {!needsList && !full
            ? fields.map((axis, index) => {
                if (axis === size)
                  return available.length ? (
                    <Field key={axis.title} label={asksOwn ? "Tallas nuevas" : "Tallas"}>
                      <Text style={styles.hint}>Puedes marcar varias tallas.</Text>
                      <VariantChips
                        name="Talla"
                        values={available}
                        selected={sizes}
                        disabled={disabled}
                        onChange={(next) => {
                          setError("");
                          setSizes(next);
                        }}
                      />
                    </Field>
                  ) : null;
                const values = remainingValues(fields, index, options, existing, taken);
                if (!values.length) return null;
                return (
                  <Field key={axis.title} label={asksOwn ? "Talla nueva" : axis.title}>
                    <PillGroup
                      accessibilityLabel={asksOwn ? "Talla nueva" : axis.title}
                      value={options[axis.title] ?? null}
                      options={values.map((value) => ({ value, label: value }))}
                      onChange={(value) => {
                        setError("");
                        if (options[axis.title] === value) return;
                        resetSizes();
                        setOptions(
                          Object.fromEntries(
                            fields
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
          {axes.length || needsList ? null : (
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
              {size ? (
                batch.length > 1 && !showSkus && !batch.some((row) => row.sku) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowSkus(true)}
                    style={styles.textAction}
                  >
                    <Text style={styles.link}>Asignar SKU por talla (opcional)</Text>
                  </Pressable>
                ) : (
                  batch.map((row) => {
                    const value = row.options[size.title];
                    return (
                      <Field key={value} label={"SKU de " + row.title + " (opcional)"}>
                        <TextInput
                          accessibilityLabel={"SKU de " + row.title}
                          value={sizeSkus[value] ?? ""}
                          onChangeText={(text) => {
                            setError("");
                            setSizeSkus((current) => ({ ...current, [value]: text }));
                          }}
                          editable={!disabled}
                          maxLength={100}
                          autoCapitalize="characters"
                          placeholder="Sin SKU"
                          placeholderTextColor={theme.placeholderText}
                          style={styles.input}
                        />
                      </Field>
                    );
                  })
                )
              ) : (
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
              )}
              <Text style={styles.hint}>
                {priced
                  ? "Al añadirla a la lista podrás ponerle el precio y las existencias."
                  : "El precio y las existencias se ponen cuando la variante esté guardada."}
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
            {loading
              ? "Cargando opciones…"
              : open
                ? batch.length > 1
                  ? `Añadir ${batch.length} tallas`
                  : "Añadir a la lista"
                : "Añadir variante"}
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
    sheetAction: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12 },
    dim: { opacity: 0.5 },
    // The sheet lays its footer out in a row: without flex the buttons get no width.
    footer: { flex: 1, gap: 10 },
    footerActions: { flexDirection: "row", gap: 10 },
  });
