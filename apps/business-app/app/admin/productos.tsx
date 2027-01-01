import { mediaVariant } from "@agestyles/api-client/media";
import { Icon } from "@agestyles/icons";
import {
  Button,
  PillGroup,
  SearchField,
  StatusBadge,
  type BadgeTone,
  useDialog,
  useToast,
} from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Suggestions } from "../../components/admin-choices";
import { StoreFilter } from "../../components/admin-store-filter";
import { CategoryPicker, categoryPath, type CategoryNode } from "../../components/category-picker";
import {
  ManagementPager,
  ManagementPanel,
  ResponsiveManagementList,
} from "../../components/management-list";
import { OperationList, Row, Section } from "../../components/operation-list";
import { ReasonSheet } from "../../components/reason-sheet";
import { useAdmin } from "../../context/admin-context";
import { useBackCloses } from "../../hooks/use-back-closes";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { usePanelParam } from "../../hooks/use-panel-param";
import { useResponsive } from "../../hooks/use-responsive";
import { money, serverMessage, shortDate } from "../../lib/admin";
import { tellApart } from "../../lib/admin-categories";
import { variantLabel } from "../../lib/variants";

type State =
  "published" | "draft" | "proposed" | "rejected" | "withdrawn" | "archived" | "plan_hidden";
type Listed = {
  id: string;
  title: string;
  thumbnail: string | null;
  state: State;
  store: string | null;
  category: string | null;
  category_id?: string | null;
  created_at: string;
  /** Null without any offer; missing from a server of before. */
  sale?: {
    from: number | null;
    to: number | null;
    available: number | null;
    skus: string[];
  } | null;
};
type Brand = { id: string; name: string };
type Product = {
  id: string;
  title: string;
  description: string;
  status: string;
  created_at?: string;
  photos: string[];
  category: Brand | null;
  brand: Brand | null;
  brands: Brand[];
  withdrawn: { reason: string; at: string } | null;
  archived: boolean;
  hidden_by_plan: boolean;
  stores: {
    id: string;
    name: string;
    variants: {
      id: string;
      title?: string | null;
      sku: string | null;
      price: number;
      available: number | null;
    }[];
  }[];
};

const STATES: Record<State, { label: string; many: string; tone: BadgeTone }> = {
  published: { label: "A la venta", many: "A la venta", tone: "success" },
  withdrawn: { label: "Retirado por AgeStyles", many: "Retirados", tone: "error" },
  draft: { label: "Oculto o borrador", many: "Ocultos y borradores", tone: "neutral" },
  proposed: { label: "En revisión", many: "En revisión", tone: "warning" },
  rejected: { label: "Rechazado", many: "Rechazados", tone: "error" },
  archived: { label: "Archivado", many: "Archivados", tone: "neutral" },
  plan_hidden: { label: "Oculto por el plan", many: "Ocultos por el plan", tone: "warning" },
};
const ORDER = Object.keys(STATES) as State[];
const LIMIT = 20;

const priceOf = ({ sale }: Listed) =>
  !sale || sale.from === null
    ? "Sin precio"
    : `${sale.from === sale.to ? "" : "Desde "}${money(sale.from)}`;
const stockOf = ({ sale }: Listed) => (sale?.available == null ? "—" : String(sale.available));
const skuOf = ({ sale }: Listed) =>
  !sale?.skus.length
    ? "—"
    : sale.skus.length === 1
      ? sale.skus[0]
      : `${sale.skus[0]} y ${sale.skus.length - 1} más`;

/** Products of every store (AG-254): see, edit, take off sale with a reason and put back. */
export default function AdminProductsScreen() {
  const theme = useBusinessTheme();
  const { adminRequest } = useAdmin();
  const router = useRouter();
  const { isWideWeb } = useResponsive();
  const panel = usePanelParam("producto");
  const { tienda } = useLocalSearchParams<{ tienda?: string }>();
  const store = typeof tienda === "string" && /^sel_\w+$/.test(tienda) ? tienda : "";
  const openId = /^prod_[\w-]+$/.test(panel.id) ? panel.id : null;
  const [products, setProducts] = useState<Listed[]>([]);
  const [states, setStates] = useState<Partial<Record<State, number>>>({});
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [state, setState] = useState<State | "all">("all");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => setOffset(0), [store]);
  useEffect(() => {
    adminRequest<{ categories: CategoryNode[] }>("/admin/agestyles/codifiers/categories")
      .then((data) => setCategories(tellApart(data.categories ?? [])))
      .catch(() => undefined);
  }, [adminRequest]);

  const load = useCallback(async () => {
    const ticket = ++version.current;
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest<{
        products: Listed[];
        states: Partial<Record<State, number>>;
        count: number;
      }>(
        `/admin/agestyles/products?${new URLSearchParams({
          offset: String(offset),
          ...(query ? { q: query } : {}),
          ...(store ? { tienda: store } : {}),
          ...(category ? { categoria: category } : {}),
          ...(state === "all" ? {} : { estado: state }),
        })}`,
      );
      if (ticket !== version.current) return;
      setProducts(data.products);
      setStates(data.states);
      setCount(data.count);
    } catch (cause) {
      if (ticket === version.current)
        setError(serverMessage(cause, "No se pudieron cargar los productos."));
    } finally {
      if (ticket === version.current) setLoading(false);
    }
  }, [adminRequest, category, offset, query, state, store]);
  useEffect(() => {
    void load();
  }, [load]);

  // With its branch: two categories can have the same name (AG-304).
  const placeOf = (product: Listed) =>
    categoryPath(categories, product.category_id) || product.category || "Sin categoría";

  return (
    <OperationList
      title="Productos"
      scope={store ? undefined : "Marketplace · Todas las tiendas"}
      subtitle="Los productos de todas las tiendas, para revisarlos, corregirlos o retirarlos."
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    >
      <View style={styles.tools}>
        <View style={isWideWeb && styles.bar}>
          <Tool wide={isWideWeb} label="Buscar" grow>
            <SearchField value={text} onChangeText={setText} placeholder="Nombre o SKU" />
          </Tool>
          <Tool wide={isWideWeb} label="Tienda">
            <StoreFilter value={store} onChange={(id) => router.setParams({ tienda: id })} />
          </Tool>
          <View style={isWideWeb && styles.category}>
            <CategoryPicker
              label="Categoría"
              rootLabel="Todas las categorías"
              categories={[
                { id: "none", name: "Sin categoría", parent_category_id: null },
                ...categories,
              ]}
              value={category}
              onChange={(id) => {
                setCategory(id);
                setOffset(0);
              }}
            />
          </View>
        </View>
        <PillGroup<State | "all">
          accessibilityLabel="Estado del producto"
          value={state}
          onChange={(next) => {
            setState(next);
            setOffset(0);
          }}
          options={[
            { value: "all", label: "Todos" },
            ...ORDER.filter((key) => states[key] || key === state || key === "published").map(
              (key) => ({
                value: key,
                label: states[key] ? `${STATES[key].many} · ${states[key]}` : STATES[key].many,
              }),
            ),
          ]}
        />
      </View>
      <Section title={`Productos (${count})`} plain>
        {products.length ? (
          <ResponsiveManagementList
            caption="Productos del marketplace"
            rows={products}
            rowKey={(product) => product.id}
            actionLabel={(product) => `${product.title}: abrir`}
            onOpen={(product) => panel.open(product.id)}
            columns={[
              {
                id: "name",
                label: "Producto",
                width: "28%",
                render: (product) => (
                  <View style={styles.cell}>
                    <Thumb product={product} small />
                    <span>
                      {product.title}
                      <span className="ag-cell-detail">{placeOf(product)}</span>
                    </span>
                  </View>
                ),
              },
              {
                id: "store",
                label: "Tienda",
                width: "14%",
                render: (product) => product.store ?? "Sin tienda",
              },
              { id: "sku", label: "SKU", width: "14%", render: skuOf },
              { id: "price", label: "Precio", width: "12%", render: priceOf },
              { id: "stock", label: "Existencias", width: "12%", render: stockOf },
              {
                id: "state",
                label: "Estado",
                width: "11%",
                render: (product) => <StateBadge state={product.state} />,
              },
            ]}
            renderCompact={() => (
              <View
                style={[styles.list, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                {products.map((product) => (
                  <Pressable
                    key={product.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${product.title}: abrir`}
                    onPress={() => panel.open(product.id)}
                    style={({ pressed }) => [
                      styles.row,
                      { borderBottomColor: theme.border },
                      pressed && { backgroundColor: theme.quietSurface },
                    ]}
                  >
                    <Thumb product={product} />
                    <View style={styles.copy}>
                      <Text style={[styles.name, { color: theme.text }]}>{product.title}</Text>
                      <Text style={[styles.text, { color: theme.muted }]}>
                        {[product.store ?? "Sin tienda", placeOf(product)].join(" · ")}
                      </Text>
                      <Text style={[styles.text, { color: theme.text }]}>
                        {[
                          priceOf(product),
                          product.sale?.available == null
                            ? ""
                            : `${product.sale.available} ${product.sale.available === 1 ? "disponible" : "disponibles"}`,
                          product.sale?.skus.length ? `SKU ${skuOf(product)}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      <View style={styles.start}>
                        <StateBadge state={product.state} />
                      </View>
                    </View>
                    <Icon name="chevronRight" size={20} color={theme.muted} />
                  </Pressable>
                ))}
              </View>
            )}
          />
        ) : !loading ? (
          <Text style={[styles.text, styles.pad, { color: theme.muted }]}>
            No hay productos que coincidan.
          </Text>
        ) : null}
        <ManagementPager
          count={count}
          offset={offset}
          limit={LIMIT}
          loading={loading}
          onChange={setOffset}
        />
      </Section>
      {openId ? (
        <ProductPanel
          key={openId}
          id={openId}
          categories={categories}
          onClose={panel.close}
          onStore={(id) => void panel.close().then(() => router.setParams({ tienda: id }))}
          onChanged={() => void load()}
        />
      ) : null}
    </OperationList>
  );
}

/** Beside each other in a wide browser, each with its name above like the category's. */
function Tool({
  wide,
  label,
  grow,
  children,
}: {
  wide: boolean;
  label: string;
  grow?: boolean;
  children: React.ReactNode;
}) {
  const theme = useBusinessTheme();
  if (!wide) return <>{children}</>;
  return (
    <View style={[styles.tool, grow && styles.search]}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      {children}
    </View>
  );
}

function StateBadge({ state }: { state: State }) {
  return (
    <StatusBadge
      label={STATES[state]?.label ?? "Otro estado"}
      tone={STATES[state]?.tone ?? "neutral"}
    />
  );
}

function Thumb({ product, small }: { product: Listed; small?: boolean }) {
  const theme = useBusinessTheme();
  return (
    <View
      style={[styles.thumb, small && styles.thumbSmall, { backgroundColor: theme.quietSurface }]}
    >
      {product.thumbnail ? (
        <Image
          source={{ uri: mediaVariant(product.thumbnail, 400) }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Icon name="package" size={22} color={theme.muted} />
      )}
    </View>
  );
}

function ProductPanel({
  id,
  categories,
  onClose,
  onStore,
  onChanged,
}: {
  id: string;
  categories: CategoryNode[];
  onClose: () => Promise<void>;
  /** «Ver los productos de esta tienda». */
  onStore: (id: string) => void;
  onChanged: () => void;
}) {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const { adminRequest } = useAdmin();
  const dialog = useDialog();
  const toast = useToast();
  const router = useRouter();
  const [product, setProduct] = useState<Product | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: null as string | null,
    brand: null as string | null,
  });
  const [brandQuery, setBrandQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reasonError, setReasonError] = useState("");
  const path = `/admin/agestyles/products/${id}`;

  const show = useCallback((next: Product) => {
    setProduct(next);
    setForm({
      title: next.title,
      description: next.description,
      category: next.category?.id ?? null,
      brand: next.brand?.id ?? null,
    });
  }, []);
  const load = useCallback(async () => {
    try {
      show((await adminRequest<{ product: Product }>(path)).product);
      setError("");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo abrir el producto."));
    }
  }, [adminRequest, path, show]);
  useEffect(() => {
    void load();
  }, [load]);
  const back = useRef<() => void>(() => void onClose());
  useBackCloses(() => back.current());

  if (!product)
    return (
      <ManagementPanel wide={isWideWeb} fullScreen title="Producto" onClose={() => void onClose()}>
        <Text style={[styles.text, styles.pad, { color: theme.muted }]}>
          {error || "Cargando el producto…"}
        </Text>
      </ManagementPanel>
    );

  const changes = {
    ...(form.title.trim() !== product.title ? { title: form.title.trim() } : {}),
    ...(form.description !== product.description ? { description: form.description } : {}),
    ...(form.category && form.category !== product.category?.id
      ? { category_id: form.category }
      : {}),
    ...(form.brand !== (product.brand?.id ?? null) ? { brand_value_id: form.brand } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const state: State = product.withdrawn
    ? "withdrawn"
    : product.status === "draft" && product.archived
      ? "archived"
      : product.status === "draft" && product.hidden_by_plan
        ? "plan_hidden"
        : (product.status as State);
  // A brand of the product alone is not in the shared list.
  const brandName = [product.brand, ...product.brands].find(
    (brand) => brand?.id === form.brand,
  )?.name;
  const term = brandQuery.trim().toLowerCase();
  const brands = term
    ? product.brands.filter(({ name }) => name.toLowerCase().includes(term)).slice(0, 8)
    : [];

  async function close() {
    if (
      !dirty ||
      (await dialog.confirm({
        title: "¿Descartar los cambios?",
        message: "Lo que has escrito en este producto no se guardará.",
        confirmLabel: "Descartar",
        cancelLabel: "Seguir editando",
      }))
    )
      await onClose();
  }
  back.current = () => (withdrawing ? setWithdrawing(false) : void close());

  async function save() {
    if (busy) return;
    if (!form.title.trim()) return setError("Escribe el nombre del producto.");
    setBusy(true);
    setError("");
    try {
      show((await adminRequest<{ product: Product }>(path, "POST", changes)).product);
      toast.show("Producto guardado.", "success");
      onChanged();
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar el producto."));
    } finally {
      setBusy(false);
    }
  }

  async function visibility(action: "withdraw" | "publish", reason?: string) {
    if (busy) return;
    if (
      action === "publish" &&
      !(await dialog.confirm({
        title: product?.withdrawn ? "¿Volver a permitir su venta?" : "¿Publicar el producto?",
        message: product?.withdrawn
          ? "Quedará como estaba antes de retirarlo. Avisaremos a la tienda."
          : "Se verá en la Tienda con el precio que tiene.",
        confirmLabel: product?.withdrawn ? "Devolver a la venta" : "Publicar",
      }))
    )
      return;
    setBusy(true);
    setReasonError("");
    try {
      const { status } = await adminRequest<{ status: string }>(
        `${path}/${action}`,
        "POST",
        reason ? { reason } : {},
      );
      setWithdrawing(false);
      toast.show(
        action === "withdraw"
          ? "Producto retirado de la venta."
          : status === "published"
            ? product?.withdrawn
              ? "El producto vuelve a estar a la venta."
              : "El producto ya está a la venta."
            : "Marca quitada: la tienda ya puede publicarlo.",
        "success",
      );
      onChanged();
      await load();
    } catch (cause) {
      const message = serverMessage(cause, "No se pudo cambiar el producto.");
      if (action === "withdraw") setReasonError(message);
      else toast.show(message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ManagementPanel
      wide={isWideWeb}
      fullScreen
      title={product.title}
      onClose={() => void close()}
      footer={
        dirty ? (
          <Button
            title="Guardar cambios"
            loading={busy}
            style={styles.grow}
            onPress={() => void save()}
          />
        ) : undefined
      }
    >
      <View style={styles.panel}>
        <View style={styles.start}>
          <StatusBadge
            label={STATES[state]?.label ?? "Otro estado"}
            tone={STATES[state]?.tone ?? "neutral"}
          />
        </View>
        {error ? (
          <Text accessibilityRole="alert" style={[styles.text, { color: theme.error }]}>
            {error}
          </Text>
        ) : null}
        {product.withdrawn ? (
          <Text style={[styles.text, { color: theme.text }]}>
            Retirado el {shortDate(product.withdrawn.at)}. Motivo: {product.withdrawn.reason}
          </Text>
        ) : null}
        {product.photos.length ? (
          <View style={styles.photos}>
            {product.photos.map((url) => (
              <Image
                key={url}
                source={{ uri: mediaVariant(url, 400) }}
                style={styles.photo}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            ))}
          </View>
        ) : null}
        <Field label="Nombre">
          <TextInput
            value={form.title}
            maxLength={200}
            onChangeText={(title) => setForm({ ...form, title })}
            accessibilityLabel="Nombre del producto"
            style={theme.field}
          />
        </Field>
        <Field label="Descripción">
          <TextInput
            multiline
            value={form.description}
            maxLength={5000}
            onChangeText={(description) => setForm({ ...form, description })}
            accessibilityLabel="Descripción del producto"
            style={[theme.field, styles.description]}
          />
        </Field>
        <CategoryPicker
          label="Categoría"
          categories={categories}
          value={form.category}
          onChange={(category) => setForm({ ...form, category })}
        />
        <Field label={`Marca: ${brandName ?? "sin marca"}`}>
          <TextInput
            value={brandQuery}
            onChangeText={setBrandQuery}
            placeholder="Buscar otra marca"
            placeholderTextColor={theme.muted}
            accessibilityLabel="Buscar marca"
            style={theme.field}
          />
          <Suggestions
            label="Elegir marca"
            items={brands.map(({ name }) => name)}
            select={(name) => {
              setForm({
                ...form,
                brand: product.brands.find((brand) => brand.name === name)?.id ?? null,
              });
              setBrandQuery("");
            }}
          />
          {form.brand ? (
            <Button
              title="Quitar la marca"
              variant="secondary"
              onPress={() => setForm({ ...form, brand: null })}
            />
          ) : null}
        </Field>
      </View>
      <View style={styles.sections}>
        {product.stores.map((store) => (
          <Section key={store.id} title={`Lo vende ${store.name}`}>
            {store.variants.map((variant) => (
              <Row
                key={variant.id}
                title={variantLabel(variant.title) || "Única"}
                detail={[
                  variant.sku ? `SKU ${variant.sku}` : "",
                  variant.available === null
                    ? "sin existencias anotadas"
                    : `${variant.available} disponibles`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={money(variant.price)}
              />
            ))}
            {store.variants.length ? null : <Row title="Todavía sin precio" />}
            <Row
              title="Ver los productos de esta tienda"
              icon="store"
              action={() => onStore(store.id)}
            />
          </Section>
        ))}
        <Section title="Venta">
          <View style={styles.pad}>
            {product.withdrawn || state === "draft" || state === "archived" ? (
              <>
                <Text style={[styles.text, { color: theme.muted }]}>
                  {product.withdrawn
                    ? "Mientras esté retirado, la tienda puede corregirlo pero no publicarlo."
                    : "La tienda lo tiene fuera de la vista de los compradores."}
                </Text>
                <Button
                  title={product.withdrawn ? "Devolver a la venta" : "Publicar"}
                  disabled={busy || dirty}
                  onPress={() => void visibility("publish")}
                />
              </>
            ) : null}
            {!product.withdrawn && ["published", "draft"].includes(product.status) ? (
              <>
                <Text style={[styles.text, { color: theme.muted }]}>
                  Al retirarlo deja de verse y la tienda no podrá volver a publicarlo por su cuenta.
                  Leerá el motivo. Los pedidos ya hechos siguen adelante.
                </Text>
                <Button
                  title="Retirar de la venta"
                  variant="danger"
                  disabled={busy || dirty}
                  onPress={() => setWithdrawing(true)}
                />
              </>
            ) : null}
            {product.status === "proposed" ? (
              <Button
                title="Decidir en Productos en revisión"
                variant="secondary"
                onPress={() => void onClose().then(() => router.push("/admin/revision"))}
              />
            ) : null}
          </View>
        </Section>
      </View>
      <ReasonSheet
        visible={withdrawing}
        title="¿Por qué se retira?"
        message="La tienda recibirá este motivo para poder corregirlo."
        confirmLabel="Retirar de la venta"
        suggestions={[
          "Es un producto que no se puede vender aquí",
          "Las fotos no son del producto",
          "El precio o la descripción engañan",
        ]}
        busy={busy}
        error={reasonError}
        onConfirm={(reason) => void visibility("withdraw", reason)}
        onClose={() => {
          setWithdrawing(false);
          setReasonError("");
        }}
      />
    </ManagementPanel>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const theme = useBusinessTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { gap: 10 },
  bar: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 },
  tool: { gap: 6 },
  search: { flexGrow: 1, flexBasis: 220 },
  category: { flexGrow: 1, flexBasis: 240 },
  list: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  cell: { flexDirection: "row", alignItems: "center", gap: 10 },
  thumbSmall: { width: 40, height: 40 },
  row: {
    minHeight: 76,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 3 },
  name: { fontSize: 15, fontWeight: "600" },
  text: { fontSize: 14, lineHeight: 20 },
  sections: { paddingHorizontal: 16 },
  pad: { padding: 14, gap: 10 },
  start: { alignItems: "flex-start" },
  panel: { padding: 16, gap: 14 },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: { width: 88, height: 88, borderRadius: 10 },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: "600" },
  description: { minHeight: 120, paddingVertical: 10, textAlignVertical: "top" },
  grow: { flex: 1 },
});
