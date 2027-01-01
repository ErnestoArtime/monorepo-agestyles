import { explainError } from "@agestyles/api-client/error-cause";
import { mediaVariant } from "@agestyles/api-client/media";
import { useNotice } from "../hooks/use-notice";
import { BottomSheet, Button, ConfirmDialog, PillGroup, useDialog } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { OperationList, Section } from "./operation-list";
import { useBusinessTheme } from "../hooks/use-business-theme";

export type LinkKind = "none" | "category" | "product" | "seller" | "url";
type Banner = {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string;
  cta: string | null;
  link: { kind: LinkKind; value: string | null; label: string | null };
  active: boolean;
};
export type HomeContent = { banners: Banner[]; featured_product_ids: string[] };
export type HomeProduct = { id: string; title: string; thumbnail: string | null };
export type Named = { id: string; name: string };

const MAX_BANNERS = 8;
const MAX_FEATURED = 24;
/** Banners are wide: 2000 px on the long side keeps them sharp on large screens. */
const BANNER_EDGE = 2000;
const LINK_OPTIONS: { value: LinkKind; label: string }[] = [
  { value: "none", label: "Sin enlace" },
  { value: "category", label: "Categoría" },
  { value: "product", label: "Producto" },
  { value: "seller", label: "Tienda" },
  { value: "url", label: "Página web" },
];

const emptyBanner = (): Banner => ({
  id: `bnr_${Date.now().toString(36)}`,
  title: "",
  subtitle: null,
  image_url: "",
  cta: null,
  link: { kind: "none", value: null, label: null },
  active: true,
});

/** API messages in Spanish (our validation) are shown; anything else gets the fallback. */
function errorMessage(cause: unknown, fallback: string) {
  const status = (cause as { status?: number })?.status;
  if (status === 401) return "Tu sesión ha caducado. Vuelve a entrar.";
  if (status === 403) return "Tu cuenta no tiene permiso para cambiar esta portada.";
  const message = cause instanceof Error ? cause.message : "";
  return /[áéíóúñ¿]|banner|destac|tienda/i.test(message) && message.length < 200
    ? message
    : fallback;
}

function move<T>(list: T[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

const matches = (text: string, query: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .includes(query.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());

/**
 * «Portada de la Tienda» (AG-34): the banner carousel and the featured products of Tienda's
 * home page. Changes stay here until «Guardar portada»; the API validates them again.
 */
export type HomeEditorData = {
  content: HomeContent;
  products: HomeProduct[];
  categories: Named[];
  sellers?: Named[];
  /** False for members who may see but not change it (the server decides). */
  can_edit?: boolean;
};

export function HomeEditor({
  title,
  subtitle,
  emptyBanners,
  featuredHelp,
  savedNotice,
  linkKinds,
  load: loadData,
  save: saveData,
  upload: adminUpload,
  backLabel,
}: {
  backLabel?: string;
  title: string;
  subtitle: string;
  emptyBanners: string;
  featuredHelp: string;
  savedNotice: string;
  linkKinds: LinkKind[];
  load: () => Promise<HomeEditorData>;
  save: (content: HomeContent) => Promise<HomeContent>;
  upload: (form: FormData) => Promise<{ files: { id: string; url: string }[] }>;
}) {
  const dialog = useDialog();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [canEdit, setCanEdit] = useState(true);
  const [content, setContent] = useState<HomeContent>({ banners: [], featured_product_ids: [] });
  const [products, setProducts] = useState<HomeProduct[]>([]);
  const [categories, setCategories] = useState<Named[]>([]);
  const [sellers, setSellers] = useState<Named[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Banner | null>(null);
  const opened = useRef("");
  const [removing, setRemoving] = useState<{ kind: "banner" | "featured"; id: string } | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  // Browsing list of products to feature (not only by search); grows on demand.
  const [listSize, setListSize] = useState(24);
  const [linkQuery, setLinkQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const home = await loadData();
      setContent(home.content);
      setProducts(home.products ?? []);
      setCategories(home.categories ?? []);
      setSellers(home.sellers ?? []);
      setCanEdit(home.can_edit !== false);
      setDirty(false);
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo cargar la portada."));
    } finally {
      setLoading(false);
    }
  }, [loadData]);

  useEffect(() => {
    void load();
  }, [load]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const change = (next: HomeContent) => {
    setContent(next);
    setDirty(true);
    setNotice("");
  };

  async function save() {
    setSaving(true);
    setError("");
    try {
      setContent(await saveData(content));
      setDirty(false);
      setNotice(savedNotice);
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo guardar la portada."));
    } finally {
      setSaving(false);
    }
  }

  async function pickImage() {
    if (!editing) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setUploading(true);
    setError("");
    try {
      const longest = Math.max(asset.width, asset.height);
      const resize =
        longest > BANNER_EDGE
          ? asset.width >= asset.height
            ? { width: BANNER_EDGE }
            : { height: BANNER_EDGE }
          : null;
      const photo = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], {
        compress: 0.85,
        format: SaveFormat.JPEG,
      });
      const form = new FormData();
      const name = `portada-${Date.now()}.jpg`;
      if (Platform.OS === "web") form.append("files", await (await fetch(photo.uri)).blob(), name);
      else form.append("files", { uri: photo.uri, name, type: "image/jpeg" } as unknown as Blob);
      const { files } = await adminUpload(form);
      if (!files[0]?.url) throw new Error("upload");
      setEditing({ ...editing, image_url: files[0].url });
    } catch (cause) {
      setError(
        explainError(cause, "No se pudo subir la imagen. Revisa la conexión y prueba otra vez."),
      );
    } finally {
      setUploading(false);
    }
  }

  function openBanner(banner: Banner) {
    opened.current = JSON.stringify(banner);
    setEditing(banner);
    setLinkQuery("");
  }

  /** Escape, the cross or a click outside lost what was written in it (AG-304). */
  async function closeBanner() {
    if (
      editing &&
      JSON.stringify(editing) !== opened.current &&
      !(await dialog.confirm({
        tone: "warning",
        title: "¿Cerrar sin aplicar?",
        message: "Lo que has escrito en este banner se perderá.",
        confirmLabel: "Cerrar sin aplicar",
        cancelLabel: "Seguir editando",
        highlightCancel: true,
      }))
    )
      return;
    setEditing(null);
  }

  function applyBanner() {
    // Over the open sheet: a line on the page behind it would not be seen.
    const problem = (message: string) =>
      void dialog.notify({ tone: "warning", title: "Falta algo en el banner", message });
    if (!editing) return;
    if (!editing.title.trim()) return problem("Escribe el título del banner.");
    if (!/^https:\/\//.test(editing.image_url)) return problem("Sube una imagen para el banner.");
    if (editing.link.kind !== "none" && !editing.link.value)
      return problem("Elige a dónde lleva el banner.");
    if (editing.link.kind === "url" && !/^https:\/\//.test(editing.link.value ?? ""))
      return problem("La página web debe empezar por https://.");
    setError("");
    const exists = content.banners.some((banner) => banner.id === editing.id);
    change({
      ...content,
      banners: exists
        ? content.banners.map((banner) => (banner.id === editing.id ? editing : banner))
        : [...content.banners, editing],
    });
    setEditing(null);
  }

  const linkChoices: Named[] =
    editing?.link.kind === "category"
      ? categories
      : editing?.link.kind === "seller"
        ? sellers
        : editing?.link.kind === "product"
          ? products.map((p) => ({ id: p.id, name: p.title }))
          : [];
  const filteredLinkChoices = linkChoices
    .filter((choice) => !linkQuery.trim() || matches(choice.name, linkQuery.trim()))
    .slice(0, 12);
  const candidatePool = products.filter(
    (p) =>
      !content.featured_product_ids.includes(p.id) &&
      (!productQuery.trim() || matches(p.title, productQuery.trim())),
  );
  const featuredCandidates = candidatePool.slice(0, listSize);

  const linkSummary = (banner: Banner) =>
    banner.link.kind === "none"
      ? "Sin enlace"
      : `${LINK_OPTIONS.find((o) => o.value === banner.link.kind)?.label}: ${banner.link.label ?? banner.link.value}`;

  return (
    <OperationList
      backLabel={backLabel}
      title={title}
      subtitle={subtitle}
      loading={loading}
      error={editing ? "" : error}
      empty=""
      isEmpty={false}
      onRefresh={() => void load()}
      save={canEdit ? { dirty, saving, onSave: () => void save() } : undefined}
    >
      {canEdit || loading ? null : (
        <Text style={[styles.muted, { marginBottom: 12 }]}>
          Solo el propietario o la administración de la tienda pueden cambiarla.
        </Text>
      )}

      <Section title={`Banners (${content.banners.length}/${MAX_BANNERS})`}>
        {content.banners.length ? null : (
          <Text style={[styles.muted, styles.pad]}>{emptyBanners}</Text>
        )}
        {content.banners.map((banner, index) => (
          <View key={banner.id} style={styles.row}>
            <View style={styles.bannerThumb}>
              <Image
                source={{ uri: mediaVariant(banner.image_url, 400) }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
            </View>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{banner.title}</Text>
              <Text style={styles.muted}>
                {banner.active ? "Visible" : "Oculto"} · {linkSummary(banner)}
              </Text>
            </View>
            <View style={[styles.tools, !canEdit && styles.hidden]}>
              <IconButton
                icon="chevronUp"
                label="Subir"
                disabled={index === 0}
                onPress={() => change({ ...content, banners: move(content.banners, index, -1) })}
              />
              <IconButton
                icon="chevronDown"
                label="Bajar"
                disabled={index === content.banners.length - 1}
                onPress={() => change({ ...content, banners: move(content.banners, index, 1) })}
              />
              <IconButton
                icon={banner.active ? "eye" : "eyeOff"}
                label={banner.active ? "Ocultar" : "Mostrar"}
                onPress={() =>
                  change({
                    ...content,
                    banners: content.banners.map((b) =>
                      b.id === banner.id ? { ...b, active: !b.active } : b,
                    ),
                  })
                }
              />
              <IconButton
                icon="settings"
                label="Editar"
                onPress={() => {
                  openBanner(banner);
                }}
              />
              <IconButton
                icon="trash"
                label="Eliminar"
                onPress={() => setRemoving({ kind: "banner", id: banner.id })}
              />
            </View>
          </View>
        ))}
        {canEdit && !editing && content.banners.length < MAX_BANNERS ? (
          <View style={styles.pad}>
            <Button
              title="Añadir banner"
              variant="secondary"
              onPress={() => {
                openBanner(emptyBanner());
              }}
            />
          </View>
        ) : null}
      </Section>

      <Section title={`Destacados (${content.featured_product_ids.length}/${MAX_FEATURED})`}>
        <Text style={[styles.muted, styles.pad]}>{featuredHelp}</Text>
        {content.featured_product_ids.map((id, index) => {
          const product = productById.get(id);
          return (
            <View key={id} style={styles.row}>
              <View style={styles.thumb}>
                {product?.thumbnail ? (
                  <Image
                    source={{ uri: mediaVariant(product.thumbnail, 400) }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                ) : (
                  <Icon name="package" size={20} color={theme.muted} />
                )}
              </View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{product?.title ?? "Producto no publicado"}</Text>
              </View>
              <View style={[styles.tools, !canEdit && styles.hidden]}>
                <IconButton
                  icon="chevronUp"
                  label="Subir"
                  disabled={index === 0}
                  onPress={() =>
                    change({
                      ...content,
                      featured_product_ids: move(content.featured_product_ids, index, -1),
                    })
                  }
                />
                <IconButton
                  icon="chevronDown"
                  label="Bajar"
                  disabled={index === content.featured_product_ids.length - 1}
                  onPress={() =>
                    change({
                      ...content,
                      featured_product_ids: move(content.featured_product_ids, index, 1),
                    })
                  }
                />
                <IconButton
                  icon="trash"
                  label="Quitar"
                  onPress={() => setRemoving({ kind: "featured", id })}
                />
              </View>
            </View>
          );
        })}
        {canEdit && content.featured_product_ids.length < MAX_FEATURED ? (
          <View style={[styles.pad, styles.choices]}>
            <TextInput
              value={productQuery}
              onChangeText={setProductQuery}
              placeholder="Filtrar la lista de productos"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Filtrar la lista de productos"
              style={styles.input}
            />
            <Text style={styles.muted}>
              {candidatePool.length
                ? `Pulsa un producto para destacarlo (${candidatePool.length} ${candidatePool.length === 1 ? "disponible" : "disponibles"}).`
                : "No hay más productos que coincidan."}
            </Text>
            <View style={styles.pickGrid}>
              {featuredCandidates.map((product) => (
                <Pressable
                  key={product.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Destacar ${product.title}`}
                  onPress={() =>
                    change({
                      ...content,
                      featured_product_ids: [...content.featured_product_ids, product.id],
                    })
                  }
                  style={({ hovered }: { hovered?: boolean }) => [
                    styles.pick,
                    hovered && { borderColor: theme.action },
                  ]}
                >
                  <View style={styles.pickThumb}>
                    {product.thumbnail ? (
                      <Image
                        source={{ uri: mediaVariant(product.thumbnail, 400) }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    ) : (
                      <Icon name="package" size={20} color={theme.muted} />
                    )}
                  </View>
                  <Text style={styles.pickText} numberOfLines={2}>
                    {product.title}
                  </Text>
                  <Icon name="plus" size={16} color={theme.action} />
                </Pressable>
              ))}
            </View>
            {candidatePool.length > featuredCandidates.length ? (
              <Button
                title={`Ver más (${candidatePool.length - featuredCandidates.length})`}
                variant="secondary"
                onPress={() => setListSize(listSize + 24)}
              />
            ) : null}
          </View>
        ) : null}
      </Section>
      <BottomSheet
        visible={!!editing}
        onClose={() => void closeBanner()}
        title={
          editing && content.banners.some((b) => b.id === editing.id)
            ? "Editar banner"
            : "Nuevo banner"
        }
      >
        {editing ? (
          <View style={styles.editor}>
            <View style={styles.preview}>
              {editing.image_url ? (
                <Image
                  source={{ uri: mediaVariant(editing.image_url, 800) }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
              ) : (
                <Text style={styles.muted}>Imagen horizontal, al menos 1600 px de ancho.</Text>
              )}
            </View>
            <Button
              title={editing.image_url ? "Cambiar imagen" : "Subir imagen"}
              variant="secondary"
              loading={uploading}
              onPress={() => void pickImage()}
            />
            {error ? (
              <Text accessibilityRole="alert" style={{ color: theme.error, fontSize: 14 }}>
                {error}
              </Text>
            ) : null}
            <Field
              label="Título"
              value={editing.title}
              max={80}
              onChange={(title) => setEditing({ ...editing, title })}
            />
            <Field
              label="Subtítulo (opcional)"
              value={editing.subtitle ?? ""}
              max={160}
              onChange={(subtitle) => setEditing({ ...editing, subtitle: subtitle || null })}
            />
            <Text style={styles.label}>¿A dónde lleva?</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <PillGroup
                accessibilityLabel="Destino del banner"
                value={editing.link.kind}
                onChange={(kind) => {
                  setLinkQuery("");
                  setEditing({ ...editing, link: { kind, value: null, label: null } });
                }}
                options={LINK_OPTIONS.filter((option) => linkKinds.includes(option.value))}
              />
            </ScrollView>
            {editing.link.kind === "url" ? (
              <Field
                label="Dirección (https://…)"
                value={editing.link.value ?? ""}
                max={500}
                onChange={(value) =>
                  setEditing({
                    ...editing,
                    link: { kind: "url", value: value.trim() || null, label: null },
                  })
                }
              />
            ) : null}
            {editing.link.kind === "category" ||
            editing.link.kind === "product" ||
            editing.link.kind === "seller" ? (
              <View style={styles.choices}>
                {editing.link.value ? (
                  <Text style={styles.selected}>
                    Elegido: {editing.link.label ?? editing.link.value}
                  </Text>
                ) : null}
                <TextInput
                  value={linkQuery}
                  onChangeText={setLinkQuery}
                  placeholder="Buscar…"
                  placeholderTextColor={theme.muted}
                  accessibilityLabel="Buscar destino"
                  style={styles.input}
                />
                {filteredLinkChoices.map((choice) => (
                  <Pressable
                    key={choice.id}
                    accessibilityRole="button"
                    onPress={() =>
                      setEditing({
                        ...editing,
                        link: { kind: editing.link.kind, value: choice.id, label: choice.name },
                      })
                    }
                    style={[styles.choice, editing.link.value === choice.id && styles.choiceOn]}
                  >
                    <Text style={styles.choiceText}>{choice.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {editing.link.kind !== "none" ? (
              <Field
                label="Texto del botón (opcional)"
                value={editing.cta ?? ""}
                max={30}
                placeholder="Ver más"
                onChange={(cta) => setEditing({ ...editing, cta: cta || null })}
              />
            ) : null}
            <View style={styles.actions}>
              <Button title="Aplicar" onPress={applyBanner} />
              <Pressable accessibilityRole="button" onPress={() => void closeBanner()}>
                <Text style={styles.link}>Cancelar</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </BottomSheet>
      <ConfirmDialog
        visible={!!removing}
        tone="danger"
        title={removing?.kind === "banner" ? "¿Eliminar el banner?" : "¿Quitar de destacados?"}
        message={
          removing?.kind === "banner"
            ? "El banner dejará de mostrarse en la portada. Esta acción no se puede deshacer."
            : "El producto dejará de aparecer entre los destacados."
        }
        primary={{
          label: removing?.kind === "banner" ? "Sí, eliminar" : "Sí, quitar",
          onPress: () => {
            if (!removing) return;
            if (removing.kind === "banner")
              change({ ...content, banners: content.banners.filter((b) => b.id !== removing.id) });
            else
              change({
                ...content,
                featured_product_ids: content.featured_product_ids.filter((x) => x !== removing.id),
              });
            setRemoving(null);
          },
        }}
        secondary={{ label: "Cancelar", onPress: () => setRemoving(null) }}
        onClose={() => setRemoving(null)}
      />
    </OperationList>
  );
}

function Field({
  label,
  value,
  onChange,
  max,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  placeholder?: string;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        maxLength={max}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );
}

function IconButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: "chevronUp" | "chevronDown" | "eye" | "eyeOff" | "settings" | "trash";
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.iconButton, disabled && styles.disabled]}
    >
      <Icon name={icon} size={18} color={icon === "trash" ? theme.error : theme.text} />
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    pickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    pick: {
      width: 220,
      flexGrow: 1,
      minHeight: 56,
      padding: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    pickThumb: {
      width: 40,
      height: 40,
      borderRadius: 8,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    pickText: { flex: 1, color: theme.text, fontSize: 14 },
    saveBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      marginBottom: 12,
    },
    pad: { padding: 14 },
    row: {
      minHeight: 72,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    bannerThumb: {
      width: 96,
      height: 54,
      borderRadius: 8,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
    },
    thumb: {
      width: 48,
      height: 48,
      borderRadius: 8,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    flex: { flex: 1, minWidth: 140, gap: 3 },
    hidden: { display: "none" },
    tools: { flexDirection: "row", gap: 2, flexWrap: "wrap", justifyContent: "flex-end" },
    iconButton: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
    },
    disabled: { opacity: 0.3 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 13, fontWeight: "600" },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    selected: { color: theme.successText, fontSize: 13, fontWeight: "600" },
    editor: { padding: 14, gap: 12 },
    preview: {
      aspectRatio: 16 / 6,
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
      padding: 12,
    },
    field: { gap: 6 },
    choices: { gap: 6 },
    choice: {
      minHeight: 40,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    choiceOn: { borderColor: theme.action, backgroundColor: theme.quietSurface },
    choiceText: { color: theme.text, fontSize: 14, flexShrink: 1 },
    actions: { flexDirection: "row", alignItems: "center", gap: 14 },
    input: theme.field,
  });
