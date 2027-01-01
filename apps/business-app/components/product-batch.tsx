import type { IconName } from "@agestyles/icons";
import type { CatalogAction } from "../lib/batch-catalog";
import { useCatalogEditor, catalogPath, ChangedSheet } from "./batch-catalog";
import { havanaDay } from "@agestyles/api-client/havana";
import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { BottomSheet, Button, PillGroup } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useUnloadGuard } from "../hooks/use-leave-guard";
import { isNetworkError } from "../lib/network";
import type { StoreOffer } from "../lib/offer-skus";
import {
  priceLine,
  pricePlan,
  runBatch,
  type BatchFailure,
  type PriceKind,
} from "../lib/product-batch";
import type { SellerProduct } from "../lib/product-edit";
import { CategoryPicker, categoryPath, type CategoryNode } from "./category-picker";

type Action =
  | CatalogAction
  | "price"
  | "sale"
  | "end_sale"
  | "category"
  | "publish"
  | "hide"
  | "archive"
  | "unarchive";
const icons: Record<Action, IconName> = {
  price: "tag",
  sale: "ticket",
  end_sale: "ticket",
  category: "grid",
  publish: "eye",
  hide: "eyeOff",
  archive: "packageOut",
  unarchive: "package",
  brand: "store",
  attributes: "sliders",
  copy: "listChecks",
  sizes: "ruler",
};
const LABELS: Record<Action, string> = {
  brand: "Cambiar marca",
  attributes: "Editar características",
  copy: "Copiar características",
  sizes: "Completar tallas",
  price: "Cambiar precio",
  sale: "Rebajar",
  end_sale: "Terminar rebajas",
  category: "Cambiar categoría",
  publish: "Publicar",
  hide: "Ocultar de la Tienda",
  archive: "Archivar",
  unarchive: "Sacar del archivo",
};
const HINTS: Partial<Record<Action, string>> = {
  end_sale: "Vuelven a su precio normal ahora mismo.",
  publish: "Los compradores los verán en la Tienda. Necesitan tener precio.",
  hide: "Dejan de verse en la Tienda y quedan como borradores. Puedes volver a publicarlos.",
  archive: "Dejan de venderse y salen de tu lista. Los encontrarás en el filtro «Archivados».",
  unarchive: "Vuelven a tu lista como borradores.",
};
const DURATIONS = [3, 7, 15, 30];
const inDays = (days: number) => havanaDay(new Date(Date.now() + days * 86_400_000));
const count = (total: number) => (total === 1 ? "1 producto" : `${total} productos`);

/** What is sent for each product, fixed when it is confirmed: a retry repeats exactly the same. */
type Job = {
  check?: (id: string) => Promise<void>;
  title: string;
  done: string;
  ids: string[];
  send: (id: string) => [string, object];
};

/** «Cambiar varios a la vez» (AG-250): one action over the products marked in the list. */
export function ProductBatch({
  products,
  offers,
  onSale,
  canSell,
  canManage,
  canEditCatalog,
  onClose,
  onApplied,
}: {
  products: (SellerProduct & { archived?: boolean })[];
  offers: StoreOffer[];
  /** Products with a sale running or still to start. */
  onSale: ReadonlySet<string>;
  canSell: boolean;
  canManage: boolean;
  canEditCatalog: boolean;
  onClose: () => void;
  onApplied: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [action, setAction] = useState<Action | null>(null);
  const catalogAction =
    action === "brand" || action === "attributes" || action === "copy" || action === "sizes"
      ? action
      : null;
  const { editor, patches, check } = useCatalogEditor(catalogAction, products);
  const [kind, setKind] = useState<PriceKind>("percent");
  const [down, setDown] = useState(false);
  const [value, setValue] = useState("");
  const [percent, setPercent] = useState("");
  const [endsOn, setEndsOn] = useState(() => inDays(7));
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<BatchFailure[] | null>(null);
  const running = progress !== null;
  useUnloadGuard(running);

  useEffect(() => {
    if (action !== "category" || categories.length) return;
    request<{ product_categories: (CategoryNode & { is_active?: boolean })[] }>(
      "/vendor/product-categories?limit=500&fields=id,name,parent_category_id,is_active",
    )
      .then((data) =>
        setCategories((data.product_categories ?? []).filter((row) => row.is_active !== false)),
      )
      .catch((cause) => setError(explainError(cause, "No se pudieron cargar las categorías.")));
  }, [action, categories.length, request]);

  const archived = products.filter((product) => product.archived);
  const drafts = products.filter(({ status }) => status?.toLowerCase() === "draft");
  const published = products.filter(({ status }) => status?.toLowerCase() === "published");
  const reduced = products.filter(({ id }) => onSale.has(id));
  const priced = (id: string) =>
    offers.flatMap((offer) =>
      offer.product_id === id && offer.price !== null ? [offer.variant_id] : [],
    );
  const available: [Action, SellerProduct[]][] = [
    ...(canSell
      ? ([
          ["price", products],
          ["sale", products.filter(({ id }) => priced(id).length)],
          ["end_sale", reduced],
        ] as [Action, SellerProduct[]][])
      : []),
    ["category", products],
    ["sizes", products],
    ...(canEditCatalog
      ? ([
          ["brand", products],
          ["attributes", products],
          ["copy", products],
        ] as [Action, SellerProduct[]][])
      : []),
    ...(canManage
      ? ([
          ["publish", drafts],
          ["hide", published],
          ["archive", products.filter((product) => !product.archived)],
          ["unarchive", archived],
        ] as [Action, SellerProduct[]][])
      : []),
  ];
  const targets = available.find(([name]) => name === action)?.[1] ?? [];
  const prices = action === "price" ? pricePlan(products, offers, { kind, down, value }) : null;

  /** What the chosen action sends, or why it cannot yet. */
  function prepare(): Job | string {
    const changes = (id: string) => `/vendor/agestyles/products/${id}/changes`;
    const ids = targets.map(({ id }) => id);
    if (catalogAction)
      return {
        title: LABELS[catalogAction],
        done: "Guardado",
        ids: [...patches.keys()],
        check,
        send: (id) => [catalogPath(id), patches.get(id)!.body],
      };
    if (action === "price") {
      if (!prices || prices.problem) return prices?.problem ?? "";
      const rows = new Map(prices.plan.map((product) => [product.id, product.rows]));
      return {
        title: "Cambiando precios",
        done: "Precio cambiado",
        ids: [...rows.keys()],
        send: (id) => [
          changes(id),
          { sale: rows.get(id)!.map(({ variant_id, to }) => ({ variant_id, price: to })) },
        ],
      };
    }
    if (action === "sale") {
      const off = Number(percent.trim());
      if (!Number.isInteger(off) || off < 1 || off > 90)
        return "Escribe un porcentaje entero entre 1 y 90.";
      const variants = new Map(ids.map((id) => [id, priced(id)]));
      return {
        title: "Rebajando",
        done: "Rebajado",
        ids,
        send: (id) => [
          `/vendor/agestyles/products/${id}/discounts`,
          { action: "sale", variant_ids: variants.get(id)!, percent: off, ends_on: endsOn },
        ],
      };
    }
    if (action === "end_sale") {
      const variants = new Map(ids.map((id) => [id, priced(id)]));
      return {
        title: "Terminando rebajas",
        done: "Rebaja terminada",
        ids,
        send: (id) => [
          `/vendor/agestyles/products/${id}/discounts`,
          { action: "end_sale", variant_ids: variants.get(id)! },
        ],
      };
    }
    if (action === "category") {
      if (!categoryId) return "Elige la categoría.";
      return {
        title: "Cambiando la categoría",
        done: "Categoría guardada",
        ids,
        send: (id) => [changes(id), { category_id: categoryId }],
      };
    }
    if (action === "publish")
      return {
        title: "Publicando",
        done: "Publicado",
        ids,
        send: (id) => [changes(id), { publish: true }],
      };
    return {
      title: "Guardando",
      done: "Hecho",
      ids,
      send: (id) => [changes(id), { action }],
    };
  }

  async function run(next: Job) {
    setJob(next);
    setFailed(null);
    setError("");
    setProgress({ done: 0, total: next.ids.length });
    const result = await runBatch(
      next.ids,
      async (id) => {
        await next.check?.(id);
        const [path, body] = next.send(id);
        return request(path, "POST", body);
      },
      {
        onProgress: (done) => setProgress({ done, total: next.ids.length }),
        explain: (cause) =>
          cause instanceof ChangedSheet
            ? "La ficha cambió. Vuelve a abrir el lote para revisarla."
            : (apiMessage(cause) ?? explainError(cause, "No se pudo guardar.")),
        isOffline: isNetworkError,
      },
    );
    setProgress(null);
    setFailed(result);
    onApplied();
  }

  function confirm() {
    const next = prepare();
    if (typeof next === "string") return setError(next);
    void run(next);
  }

  const back = () => {
    setAction(null);
    setError("");
  };
  const footer = running ? undefined : failed && job ? (
    <View style={styles.footer}>
      {failed.length ? (
        <Button
          title={`Reintentar ${count(failed.length)}`}
          style={styles.grow}
          onPress={() => void run({ ...job, ids: failed.map(({ id }) => id) })}
        />
      ) : null}
      <Button
        title="Cerrar"
        variant={failed.length ? "secondary" : "primary"}
        style={styles.grow}
        onPress={onClose}
      />
    </View>
  ) : action ? (
    <View style={styles.footer}>
      <Button title="Atrás" variant="secondary" onPress={back} />
      <Button
        title={
          catalogAction
            ? `Aplicar · ${patches.size}`
            : action === "price" && prices?.plan.length
              ? `Cambiar en ${count(prices.plan.length)}`
              : `${LABELS[action]} · ${targets.length}`
        }
        style={styles.grow}
        disabled={catalogAction ? !patches.size : action === "price" && !!prices?.problem}
        onPress={confirm}
      />
    </View>
  ) : undefined;

  const input = (label: string, text: string, change: (text: string) => void) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={text}
        onChangeText={(next) => {
          change(next);
          setError("");
        }}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={theme.placeholderText}
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );

  return (
    <BottomSheet
      visible
      // Closing halfway would hide what is still being saved.
      onClose={() => (running ? undefined : onClose())}
      title={
        job && (running || failed) ? job.title : action ? LABELS[action] : count(products.length)
      }
      footer={footer}
    >
      <View style={styles.box}>
        {running ? (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              {progress.done} de {progress.total}
            </Text>
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${(progress.done / progress.total) * 100}%` }]} />
            </View>
            <Text style={styles.hint}>
              {Platform.OS === "web"
                ? "No cierres esta página hasta que termine."
                : "No cierres la app hasta que termine."}
            </Text>
          </>
        ) : failed && job ? (
          <>
            <Text accessibilityRole="alert" style={styles.text}>
              {job.done} en {job.ids.length - failed.length} de {count(job.ids.length)}.
            </Text>
            {failed.map(({ id, message }) => (
              <View key={id}>
                <Text style={styles.label}>
                  {products.find((product) => product.id === id)?.title ?? "Producto"}
                </Text>
                <Text style={styles.error}>{message}</Text>
              </View>
            ))}
          </>
        ) : !action ? (
          <View style={styles.menu}>
            {available
              .filter(([, list]) => list.length)
              .map(([name, list]) => (
                <Button
                  key={name}
                  style={styles.tile}
                  icon={icons[name]}
                  title={
                    list.length === products.length
                      ? LABELS[name]
                      : `${LABELS[name]} · ${list.length}`
                  }
                  variant="secondary"
                  onPress={() => setAction(name)}
                />
              ))}
          </View>
        ) : (
          <>
            {catalogAction ? editor : null}
            {HINTS[action] ? <Text style={styles.text}>{HINTS[action]}</Text> : null}
            {targets.length < products.length ? (
              <Text style={styles.hint}>
                Se aplica a {targets.length} de los {products.length} marcados.
              </Text>
            ) : null}
            {action === "price" ? (
              <>
                <PillGroup
                  accessibilityLabel="Cómo cambia el precio"
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: "percent", label: "Porcentaje" },
                    { value: "amount", label: "USD" },
                    { value: "fixed", label: "Precio fijo" },
                  ]}
                />
                {kind === "fixed" ? null : (
                  <PillGroup
                    accessibilityLabel="Subir o bajar"
                    value={down ? "down" : "up"}
                    onChange={(next) => setDown(next === "down")}
                    options={[
                      { value: "up", label: "Subir" },
                      { value: "down", label: "Bajar" },
                    ]}
                  />
                )}
                {input(
                  kind === "percent"
                    ? "Cuánto (%)"
                    : kind === "amount"
                      ? "Cuánto (USD)"
                      : "Precio para todas las variantes (USD)",
                  value,
                  setValue,
                )}
                {prices && value.trim() ? (
                  <>
                    {prices.problem ? (
                      <Text accessibilityRole="alert" style={styles.error}>
                        {prices.problem}
                      </Text>
                    ) : null}
                    {prices.plan.slice(0, 50).map((product) => (
                      <View key={product.id} style={styles.line}>
                        <Text style={styles.name} numberOfLines={2}>
                          {product.title}
                        </Text>
                        <Text style={styles.text}>{priceLine(product)}</Text>
                      </View>
                    ))}
                    {prices.plan.length > 50 ? (
                      <Text style={styles.hint}>Y {prices.plan.length - 50} más.</Text>
                    ) : null}
                    {prices.unpriced ? (
                      <Text style={styles.hint}>
                        {prices.unpriced === 1
                          ? "1 variante no tiene precio y se queda igual."
                          : `${prices.unpriced} variantes no tienen precio y se quedan igual.`}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
            {action === "sale" ? (
              <>
                {input("Rebaja (%)", percent, setPercent)}
                <Text style={styles.label}>Cuánto dura</Text>
                <PillGroup
                  accessibilityLabel="Cuánto dura la rebaja"
                  wrap
                  value={endsOn}
                  onChange={setEndsOn}
                  options={DURATIONS.map((days) => ({
                    value: inDays(days),
                    label: `${days} días`,
                  }))}
                />
                <Text style={styles.hint}>
                  Se calcula sobre el precio normal de cada variante. Si ya tenían una rebaja, esta
                  la sustituye.
                </Text>
              </>
            ) : null}
            {action === "category" ? (
              <>
                <CategoryPicker
                  label="Categoría nueva"
                  categories={categories}
                  value={categoryId}
                  onChange={(id) => {
                    setCategoryId(id);
                    setError("");
                  }}
                />
                {categoryId ? (
                  <Text style={styles.hint}>
                    Pasarán a «{categoryPath(categories, categoryId)}». Las características que esa
                    categoría no tenga dejarán de mostrarse.
                    {canManage ? "" : " Lo que ya está publicado se envía a revisión."}
                  </Text>
                ) : null}
              </>
            ) : null}
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 12 },
    menu: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    tile: {
      flexBasis: "47%",
      flexGrow: 1,
      minWidth: 142,
      paddingHorizontal: 6,
      paddingVertical: 8,
    },
    footer: { flexDirection: "row", flexWrap: "wrap", gap: 10, flex: 1 },
    grow: { flexGrow: 1 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    input: { ...theme.field, paddingVertical: 11 },
    line: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
    name: { flexShrink: 1, color: theme.text, fontSize: 14, lineHeight: 20, fontWeight: "600" },
    track: { height: 8, borderRadius: 4, backgroundColor: theme.quietSurface, overflow: "hidden" },
    bar: { height: 8, backgroundColor: theme.action },
  });
