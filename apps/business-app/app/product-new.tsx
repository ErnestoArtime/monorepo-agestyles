import { explainError } from "@agestyles/api-client/error-cause";
import { palette } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import { buildProductCopyDraft, type ProductCopyTone } from "@agestyles/domain/product-copy";
import { BottomSheet, Button, Card, LargeTitle, PillGroup, useToast } from "@agestyles/ui-native";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CategoryPicker, categoryPath, type CategoryNode } from "../components/category-picker";
import { hasPermission, OperationList } from "../components/operation-list";
import { SpecificationFields, type SpecField } from "../components/product-specifications";
import {
  activeValues,
  ATTRIBUTE_FIELDS,
  isBrandAttribute,
  isSizeAttribute,
  type Attribute,
} from "../lib/codifiers";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { aiErrorMessage } from "../lib/ai-errors";
import { isNetworkError } from "../lib/network";
import {
  clearProductDraft,
  draftAge,
  loadProductDraft,
  saveProductDraft,
  type ProductDraft,
} from "../lib/product-draft";

/** Prepared photo: resized and compressed on the device, then uploaded right away. */
type Photo = { uri: string; width: number; height: number };
/**
 * Photo of the form: `url` is the public address used by the product and by AI Studio. Without
 * connection the photo stays `pending` (empty `url`) and uploads when the connection returns
 * (AG-126), one request per photo so a photo already uploaded is never sent twice.
 */
type StoredPhoto = { uri: string; url: string; pending?: boolean };

/** What the server says AI Studio can do for this member (AG-27). */
type AiStatus = {
  allowed: boolean;
  describe: boolean;
  remove_background: boolean;
  studio_photo?: boolean;
  /** Web search with visible sources (AG-38); absent on older servers. */
  research?: boolean;
  used: number;
  limit: number;
};

/** Result of «Buscar datos en internet»: what was searched and which page backs each fact. */
type WebResearch = {
  searched: boolean;
  query: string;
  note: string;
  facts: { text: string; source: number }[];
  sources: { title: string; url: string }[];
};

/** Longest side after on-device resizing: sharp on phones and catalog pages, light to upload. */
const MAX_EDGE = 1600;
const TONE_OPTIONS: { value: ProductCopyTone; label: string }[] = [
  { value: "commercial", label: "Comercial" },
  { value: "technical", label: "Técnico" },
  { value: "direct", label: "Directo" },
];
const MAX_PHOTOS = 6;

/** Resize so the longest side is at most `maxEdge`, then save as a compressed JPEG. */
async function preparePhoto(asset: ImagePicker.ImagePickerAsset, maxEdge: number): Promise<Photo> {
  const longest = Math.max(asset.width, asset.height);
  const resize =
    longest > maxEdge
      ? asset.width >= asset.height
        ? { width: maxEdge }
        : { height: maxEdge }
      : null;
  const result = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });
  return { uri: result.uri, width: result.width, height: result.height };
}

/** Product creation with photos and the active store's catalogue permissions. */
export default function NewProductScreen() {
  const theme = useBusinessTheme();
  const { bottom } = useSafeAreaInsets();
  const { width, isWideWeb } = useResponsive();
  const threeColumns = isWideWeb && width >= 1240;
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, upload, member, seller, offline } = useBusiness();
  const canEdit = hasPermission(member, "products", "edit");
  const canPublish = !!member?.is_owner && hasPermission(member, "products", "manage");

  const [title, setTitle] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [variantTitle, setVariantTitle] = useState("");
  const [showVariant, setShowVariant] = useState(false);
  const [sku, setSku] = useState("");
  const [tone, setTone] = useState<ProductCopyTone>("commercial");
  const [showAiHelp, setShowAiHelp] = useState(false);
  const [photos, setPhotos] = useState<StoredPhoto[]>([]);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState("");
  const [suggestion, setSuggestion] = useState<{ title: string; description: string } | null>(null);
  const [review, setReview] = useState<{ rule: string; detail: string }[]>([]);
  const [research, setResearch] = useState<WebResearch | null>(null);
  const [addedFacts, setAddedFacts] = useState<number[]>([]);
  const [cutout, setCutout] = useState<{
    index: number;
    original: string;
    url: string;
    studio: boolean;
  } | null>(null);
  // Codificadores (AG-42): marketplace categories, brands and sizes chosen from lists.
  const [categoryOptions, setCategoryOptions] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [codifiers, setCodifiers] = useState<Attribute[]>([]);
  const [brandValueId, setBrandValueId] = useState<string | null>(null);
  const [brandQuery, setBrandQuery] = useState("");
  const [sizeAttributeId, setSizeAttributeId] = useState<string | null>(null);
  const [sizeValueIds, setSizeValueIds] = useState<string[]>([]);
  // Characteristics of the chosen category's family (AG-124), optional at creation.
  const [family, setFamily] = useState<{ name: string; fields: SpecField[] } | null>(null);
  const [specValues, setSpecValues] = useState<Record<string, string>>({});
  const [suggestedSpecs, setSuggestedSpecs] = useState<string[]>([]);
  const [specNotice, setSpecNotice] = useState("");
  // Local draft (AG-126): offered once on opening; autosave starts after that decision.
  const [createdStatus, setCreatedStatus] = useState<"published" | "proposed" | null>(null);
  const [createdId, setCreatedId] = useState("");
  const [draftOffer, setDraftOffer] = useState<ProductDraft | null>(null);
  const [draftChecked, setDraftChecked] = useState(false);
  const pendingSpecs = useRef<Record<string, string> | null>(null);
  const brandAttribute = useMemo(() => codifiers.find(isBrandAttribute) ?? null, [codifiers]);
  const brandValues = brandAttribute ? activeValues(brandAttribute) : [];
  const sizeAttributes = useMemo(
    () => codifiers.filter((a) => isSizeAttribute(a) && a.is_active !== false),
    [codifiers],
  );
  const sizeAttribute = sizeAttributes.find((a) => a.id === sizeAttributeId) ?? null;

  useEffect(() => {
    if (!seller) return;
    request<{ product_categories: CategoryNode[] }>(
      "/vendor/product-categories?limit=500&fields=id,name,parent_category_id,is_active",
    )
      .then((data) =>
        setCategoryOptions(
          (data.product_categories ?? []).filter(
            (c) => (c as CategoryNode & { is_active?: boolean }).is_active !== false,
          ),
        ),
      )
      .catch(() => setCategoryOptions([]));
    request<{ product_attributes: Attribute[] }>(
      `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
    )
      .then((data) => setCodifiers(data.product_attributes ?? []))
      .catch(() => setCodifiers([]));
  }, [request, seller]);

  useEffect(() => {
    setSpecValues({});
    setSuggestedSpecs([]);
    setSpecNotice("");
    setFamily(null);
    if (!categoryId) return;
    let active = true;
    request<{ family: { name: string } | null; fields: SpecField[] }>(
      `/vendor/agestyles/catalog-family?category_id=${encodeURIComponent(categoryId)}`,
    )
      .then((data) => {
        if (active && data.family && data.fields.length) {
          setFamily({ name: data.family.name, fields: data.fields });
          // Values recovered from a draft wait for the family of their category.
          if (pendingSpecs.current) setSpecValues(pendingSpecs.current);
        }
        pendingSpecs.current = null;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [categoryId, request]);

  // The AI copy and the checklist read the chosen names.
  useEffect(() => {
    if (categoryId) setCategory(categoryPath(categoryOptions, categoryId));
  }, [categoryId, categoryOptions]);
  useEffect(() => {
    const value = brandValues.find((v) => v.id === brandValueId);
    if (value) setBrand(value.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandValueId]);

  useEffect(() => {
    if (!seller) return;
    let active = true;
    void loadProductDraft(seller.id).then((draft) => {
      if (!active) return;
      setDraftOffer(draft);
      setDraftChecked(true);
    });
    return () => {
      active = false;
    };
  }, [seller]);

  useEffect(() => {
    if (!seller || !draftChecked || draftOffer || createdStatus) return;
    const timer = setTimeout(() => {
      void saveProductDraft(seller.id, {
        title,
        brand,
        brandValueId,
        categoryId,
        description,
        variantTitle,
        showVariant,
        sku,
        tone,
        photos: photos.map((photo) => photo.url).filter(Boolean),
        sizeAttributeId,
        sizeValueIds,
        specValues,
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [
    seller,
    draftChecked,
    draftOffer,
    createdStatus,
    title,
    brand,
    brandValueId,
    categoryId,
    description,
    variantTitle,
    showVariant,
    sku,
    tone,
    photos,
    sizeAttributeId,
    sizeValueIds,
    specValues,
  ]);

  function restoreDraft() {
    if (!draftOffer) return;
    const draft = draftOffer;
    setTitle(draft.title);
    setBrand(draft.brand);
    setBrandValueId(draft.brandValueId);
    setDescription(draft.description);
    setVariantTitle(draft.variantTitle);
    setShowVariant(draft.showVariant);
    setSku(draft.sku);
    if (TONE_OPTIONS.some((option) => option.value === draft.tone)) {
      setTone(draft.tone as ProductCopyTone);
    }
    setPhotos(draft.photos.slice(0, MAX_PHOTOS).map((url) => ({ uri: url, url })));
    setSizeAttributeId(draft.sizeAttributeId);
    setSizeValueIds(draft.sizeValueIds);
    pendingSpecs.current =
      draft.categoryId && Object.keys(draft.specValues).length ? draft.specValues : null;
    setCategoryId(draft.categoryId);
    setDraftOffer(null);
  }

  function discardDraft() {
    if (seller) void clearProductDraft(seller.id);
    setDraftOffer(null);
  }

  useEffect(() => {
    if (!seller) return;
    // AI Studio is optional: any error simply hides its buttons.
    request<AiStatus>("/vendor/agestyles/ai-studio")
      .then(setAi)
      .catch(() => setAi(null));
  }, [request, seller]);
  const aiLeft = ai ? Math.max(ai.limit - ai.used, 0) : 0;
  const canDescribe = !!ai?.allowed && ai.describe && aiLeft > 0;
  const canCutout = !!ai?.allowed && ai.remove_background && aiLeft > 0;
  const canResearch = !!ai?.allowed && !!ai.research && aiLeft > 0;

  async function suggestWithAi() {
    setAiBusy("describe");
    setAiNotice("");
    try {
      const result = await request<{
        draft: { title: string; description: string };
        used_image: boolean;
        review?: { rule: string; detail: string }[];
      }>("/vendor/agestyles/ai-studio/describe", "POST", {
        title,
        brand,
        category,
        tone,
        ...(description.trim() ? { notes: description.trim().slice(0, 600) } : {}),
        ...(photos[0]?.url ? { image_url: photos[0].url } : {}),
      });
      setSuggestion(result.draft);
      setReview(result.review ?? []);
      if (photos[0] && !result.used_image) {
        setAiNotice("La IA no pudo leer la foto; la propuesta usa solo los datos de la ficha.");
      }
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
    } catch (cause) {
      setAiNotice(
        aiErrorMessage(cause, "La IA no pudo preparar la propuesta. Inténtalo más tarde."),
      );
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
    } finally {
      setAiBusy(null);
    }
  }

  async function searchWeb() {
    setAiBusy("research");
    setAiNotice("");
    setAddedFacts([]);
    try {
      const result = await request<WebResearch>("/vendor/agestyles/ai-studio/research", "POST", {
        title,
        ...(brand.trim() ? { brand: brand.trim() } : {}),
        ...(category.trim() ? { category: category.trim() } : {}),
      });
      setResearch(result);
    } catch (cause) {
      setResearch(null);
      const message = String((cause as { message?: string })?.message ?? "");
      setAiNotice(
        message.includes("Product search")
          ? "La búsqueda en internet no está disponible ahora. Inténtalo más tarde."
          : aiErrorMessage(cause, "No se pudo buscar en internet. Inténtalo más tarde."),
      );
    } finally {
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
      setAiBusy(null);
    }
  }

  /**
   * «Sugerir características» (AG-127): fills only the empty fields; each one stays marked as a
   * suggestion until the seller changes it, and nothing is saved until the product is created.
   */
  async function suggestSpecifications() {
    if (!categoryId) return;
    setAiBusy("specs");
    setSpecNotice("");
    try {
      const result = await request<{ suggestions: Record<string, string> }>(
        "/vendor/agestyles/ai-studio/specifications",
        "POST",
        {
          category_id: categoryId,
          title: title.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(brand.trim() ? { brand: brand.trim() } : {}),
          ...(category.trim() ? { category: category.trim() } : {}),
        },
      );
      const fresh = Object.entries(result.suggestions).filter(([key]) => !specValues[key]?.trim());
      setSpecValues((current) => ({ ...current, ...Object.fromEntries(fresh) }));
      setSuggestedSpecs((current) => [...new Set([...current, ...fresh.map(([key]) => key)])]);
      setSpecNotice(
        fresh.length
          ? `La IA rellenó ${fresh.length === 1 ? "1 característica" : `${fresh.length} características`}. Revísalas antes de crear el producto.`
          : "La IA no encontró datos seguros en el nombre ni en la descripción.",
      );
    } catch (cause) {
      setSpecNotice(
        aiErrorMessage(cause, "No se pudieron sugerir características. Inténtalo más tarde."),
      );
    } finally {
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
      setAiBusy(null);
    }
  }

  /** A found fact only enters the description when the person adds it, after checking its source. */
  function addFact(index: number, text: string) {
    setDescription((current) => (current.trim() ? `${current.trim()}\n${text}` : text));
    setAddedFacts((current) => [...current, index]);
  }

  async function removeBackground(index: number, studio = false) {
    const photo = photos[index];
    if (!photo) return;
    setAiBusy(studio ? "studio" : `cutout-${index}`);
    setAiNotice("");
    try {
      const result = await request<{ url: string }>(
        "/vendor/agestyles/ai-studio/remove-background",
        "POST",
        { image_url: photo.url, ...(studio ? { style: "studio" } : {}) },
      );
      setCutout({ studio, index, original: photo.url, url: result.url });
    } catch (cause) {
      setAiNotice(aiErrorMessage(cause, "No se pudo quitar el fondo de esta foto."));
    } finally {
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
      setAiBusy(null);
    }
  }
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();
  // The message is written at the top; the button that causes it is at the bottom.
  useEffect(() => {
    if (error) toast.show(error, "error");
  }, [error, toast]);

  async function addPhotos(source: "library" | "camera") {
    setError("");
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError("Sin permiso de cámara. Puedes elegir una foto guardada.");
        return;
      }
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      quality: 1,
      // Native pickers offer a square crop; the web picker returns the original.
      allowsEditing: Platform.OS !== "web",
      aspect: [1, 1],
      allowsMultipleSelection: source === "library" && Platform.OS === "web",
      selectionLimit: MAX_PHOTOS - photos.length,
    };
    const picked =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (picked.canceled) return;
    setPreparing(true);
    try {
      const prepared = await Promise.all(
        picked.assets
          .slice(0, MAX_PHOTOS - photos.length)
          .map((asset) => preparePhoto(asset, MAX_EDGE)),
      );
      try {
        const urls = await uploadPhotos(prepared);
        setPhotos((current) =>
          [...current, ...prepared.map((photo, i) => ({ uri: photo.uri, url: urls[i]! }))].slice(
            0,
            MAX_PHOTOS,
          ),
        );
      } catch (cause) {
        if (!isNetworkError(cause)) throw cause;
        // No connection: keep the prepared photos and upload them when it returns.
        setPhotos((current) =>
          [
            ...current,
            ...prepared.map((photo) => ({ uri: photo.uri, url: "", pending: true })),
          ].slice(0, MAX_PHOTOS),
        );
        setError("Sin conexión. Las fotos se subirán solas cuando vuelva la red.");
      }
    } catch (cause) {
      setError(
        explainError(
          cause,
          "No se pudo preparar o subir la foto. Revisa la conexión y prueba otra vez.",
        ),
      );
    } finally {
      setPreparing(false);
    }
  }

  /**
   * Uploads the photos left pending, one by one, and returns the resulting list; `complete` is
   * false while some photo is still pending (no connection yet).
   */
  async function uploadPending(): Promise<{ list: StoredPhoto[]; complete: boolean }> {
    let list = photos;
    let complete = true;
    for (const photo of photos.filter((item) => item.pending)) {
      try {
        const [url] = await uploadPhotos([{ uri: photo.uri, width: 0, height: 0 }]);
        list = list.map((item) => (item.uri === photo.uri ? { uri: item.uri, url: url! } : item));
        setPhotos((current) =>
          current.map((item) => (item.uri === photo.uri ? { uri: item.uri, url: url! } : item)),
        );
      } catch {
        complete = false;
      }
    }
    return { list, complete };
  }

  const pendingCount = photos.filter((photo) => photo.pending).length;
  const [uploadingPending, setUploadingPending] = useState(false);
  useEffect(() => {
    if (offline || !pendingCount || uploadingPending) return;
    setUploadingPending(true);
    void uploadPending().then(({ complete }) => {
      setUploadingPending(false);
      if (complete) setError("");
    });
    // Runs when the connection returns or new pending photos appear.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, pendingCount]);

  function movePhoto(index: number) {
    // The first photo is the cover (thumbnail); tapping «Portada» moves a photo to the front.
    setPhotos((current) => [current[index]!, ...current.filter((_, i) => i !== index)]);
  }

  async function uploadPhotos(prepared: Photo[]): Promise<string[]> {
    if (!prepared.length) return [];
    const form = new FormData();
    for (const [index, photo] of prepared.entries()) {
      const name = `producto-${Date.now()}-${index + 1}.jpg`;
      if (Platform.OS === "web") {
        const blob = await (await fetch(photo.uri)).blob();
        form.append("files", blob, name);
      } else {
        form.append("files", { uri: photo.uri, name, type: "image/jpeg" } as unknown as Blob);
      }
    }
    const result = await upload(form);
    if (result.files.length !== prepared.length) throw new Error("upload mismatch");
    return result.files.map((file) => file.url);
  }

  async function submit() {
    const name = title.trim();
    if (!name) {
      setError("Escribe el nombre del producto.");
      return;
    }
    const missing = family?.fields.find(
      (field) => field.required && !(specValues[field.key] ?? "").trim(),
    );
    if (missing) {
      setError(`Falta una característica obligatoria: «${missing.key}».`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const uploaded = pendingCount ? await uploadPending() : { list: photos, complete: true };
      if (!uploaded.complete) {
        setError("Hay fotos sin subir. Espera a tener conexión o quítalas para crear el producto.");
        return;
      }
      const urls = uploaded.list.map((photo) => photo.url);
      // One variant per chosen size (the size attribute is Mercur's variant axis).
      const sizes = sizeAttribute
        ? activeValues(sizeAttribute).filter((v) => sizeValueIds.includes(v.id))
        : [];
      const attributes = [
        ...(brandAttribute && brandValueId
          ? [{ id: brandAttribute.id, value_ids: [brandValueId] }]
          : []),
        ...(sizeAttribute && sizes.length
          ? [{ id: sizeAttribute.id, value_ids: sizes.map((v) => v.id) }]
          : []),
      ];
      const variants = sizes.length
        ? sizes.map((size) => ({
            title: size.name,
            options: { [sizeAttribute!.name]: size.name },
            ...(sku.trim() ? { sku: `${sku.trim()}-${size.name}`.toUpperCase() } : {}),
          }))
        : [
            {
              title: variantTitle.trim() || "Única",
              ...(sku.trim() ? { sku: sku.trim() } : {}),
            },
          ];
      const { product } = await request<{
        product: { id: string; status: "published" | "proposed" };
      }>("/vendor/agestyles/products", "POST", {
        title: name,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(urls.length ? { images: urls.map((url) => ({ url })), thumbnail: urls[0] } : {}),
        ...(categoryId ? { categories: [{ id: categoryId }] } : {}),
        ...(attributes.length ? { attributes } : {}),
        ...(family && Object.values(specValues).some((value) => value.trim())
          ? {
              specifications: Object.fromEntries(
                Object.entries(specValues).filter(([, value]) => value.trim()),
              ),
            }
          : {}),
        variants,
      });
      setCreatedStatus(product.status);
      setCreatedId(product.id);
      if (seller) void clearProductDraft(seller.id);
    } catch (cause) {
      // Characteristic errors come in Spanish from the server and say which field to fix.
      const text = cause instanceof Error ? cause.message : "";
      setError(
        /característica/i.test(text)
          ? text
          : "No se pudo crear el producto. Revisa la conexión e inténtalo de nuevo.",
      );
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setTitle("");
    setBrand("");
    setCategory("");
    setDescription("");
    setVariantTitle("");
    setShowVariant(false);
    setShowAiHelp(false);
    setSku("");
    setCategoryId(null);
    setBrandValueId(null);
    setSizeAttributeId(null);
    setSizeValueIds([]);
    setSpecValues({});
    setSuggestedSpecs([]);
    setSpecNotice("");
    setPhotos([]);
    setCreatedStatus(null);
  }

  if (createdStatus) {
    const published = createdStatus === "published";
    return (
      <OperationList
        title={published ? "Ficha publicada" : "Ficha enviada a revisión"}
        subtitle=""
        loading={false}
        error=""
      >
        <Card style={styles.doneCard}>
          <View style={[styles.doneIcon, { backgroundColor: theme.successSoft }]}>
            <Icon name="check" size={24} color={theme.successText} />
          </View>
          <Text style={styles.doneText}>
            {published
              ? "Falta un paso: ponle precio y existencias para que se pueda comprar."
              : "Consulta el estado de la ficha en Productos, en el filtro «En revisión»."}
          </Text>
          {published ? (
            <Button
              title="Poner precio y existencias"
              onPress={() =>
                router.replace({ pathname: "/(tabs)/products", params: { edit: createdId } })
              }
            />
          ) : null}
          <Button
            title="Crear otro producto"
            variant={published ? "secondary" : "primary"}
            onPress={reset}
          />
          <Button
            title="Ver productos"
            variant="secondary"
            onPress={() => router.replace("/(tabs)/products")}
          />
        </Card>
      </OperationList>
    );
  }

  if (!canEdit) {
    return (
      <OperationList
        title="Nuevo producto"
        subtitle=""
        loading={false}
        error="Tu rol no permite crear productos."
      />
    );
  }

  const cover = photos[0];
  const checklist = [
    { label: "Portada", ok: !!cover },
    { label: "Nombre", ok: !!title.trim() },
    { label: "Descripción", ok: description.trim().length >= 20 },
  ];

  const photosSection = (
    <Card style={styles.card}>
      <SectionHeader title="Fotos" hint={`${photos.length}/${MAX_PHOTOS}`} styles={styles} />
      {cover ? (
        <View style={styles.coverBox}>
          <Image
            source={{ uri: cover.uri }}
            style={styles.coverImage}
            resizeMode="contain"
            accessibilityLabel="Foto de portada"
          />
          <Text style={styles.coverBadge}>{cover.pending ? "Portada · sin subir" : "Portada"}</Text>
          <View style={styles.coverActions}>
            {canCutout && cover.url ? (
              <Pressable
                onPress={() => void removeBackground(0)}
                disabled={!!aiBusy}
                accessibilityRole="button"
                accessibilityLabel="Quitar el fondo de la portada"
                style={styles.chipAction}
              >
                <Text style={styles.chipActionText}>
                  {aiBusy === "cutout-0" ? "Quitando fondo…" : "Quitar fondo"}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setPhotos((current) => current.slice(1))}
              accessibilityRole="button"
              accessibilityLabel="Quitar la portada"
              style={styles.chipAction}
            >
              <Icon name="trash" size={14} color={palette.white} />
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          onPress={() => void addPhotos("library")}
          disabled={preparing}
          accessibilityRole="button"
          accessibilityLabel="Añadir la foto de portada"
          style={({ pressed }) => [
            styles.dropzone,
            isWideWeb && styles.desktopDropzone,
            isWideWeb && !threeColumns && styles.inlineDropzone,
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.dropIcon, isWideWeb && styles.desktopDropIcon]}>
            <Icon name="package" size={isWideWeb ? 22 : 28} color={theme.action} />
          </View>
          <View style={[styles.dropText, isWideWeb && !threeColumns && styles.inlineDropText]}>
            <Text style={[styles.dropTitle, threeColumns && styles.centeredText]}>
              {preparing ? "Preparando foto…" : "Añade la foto de portada"}
            </Text>
            <Text style={[styles.dropHint, isWideWeb && !threeColumns && styles.inlineDropHint]}>
              Producto centrado, buena luz y fondo liso. Se reduce y comprime antes de subir.
            </Text>
          </View>
        </Pressable>
      )}
      {ai?.studio_photo && canCutout && cover?.url ? (
        <Button
          title={aiBusy === "studio" ? "Preparando portada…" : "Fondo de estudio"}
          variant="secondary"
          disabled={!!aiBusy || saving || preparing}
          onPress={() => void removeBackground(0, true)}
        />
      ) : null}
      {cover ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.strip}>
            {photos.slice(1).map((photo, offset) => {
              const index = offset + 1;
              return (
                <View key={`${photo.uri}-${index}`} style={styles.thumb}>
                  <Pressable
                    onPress={() => movePhoto(index)}
                    accessibilityRole="button"
                    accessibilityLabel={`Usar la foto ${index + 1} como portada`}
                    style={StyleSheet.absoluteFill}
                  >
                    <Image
                      source={{ uri: photo.uri }}
                      style={StyleSheet.absoluteFill}
                      resizeMode="cover"
                    />
                    {photo.pending ? <Text style={styles.pendingBadge}>Sin subir</Text> : null}
                  </Pressable>
                  <Pressable
                    onPress={() => setPhotos((current) => current.filter((_, i) => i !== index))}
                    accessibilityRole="button"
                    accessibilityLabel={`Quitar la foto ${index + 1}`}
                    hitSlop={12}
                    style={styles.thumbRemove}
                  >
                    <Icon name="close" size={12} color={palette.white} />
                  </Pressable>
                </View>
              );
            })}
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                onPress={() => void addPhotos("library")}
                disabled={preparing}
                accessibilityRole="button"
                accessibilityLabel="Añadir más fotos"
                style={({ pressed }) => [styles.thumb, styles.addThumb, pressed && styles.pressed]}
              >
                <Icon name="plus" size={22} color={theme.action} />
                <Text style={styles.addThumbText}>{preparing ? "…" : "Añadir"}</Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      ) : null}
      {cover ? <Text style={styles.hint}>Toca una miniatura para usarla como portada.</Text> : null}
      {Platform.OS !== "web" ? (
        <Button
          icon="scan"
          variant="secondary"
          title="Hacer foto con la cámara"
          disabled={preparing || photos.length >= MAX_PHOTOS}
          onPress={() => void addPhotos("camera")}
        />
      ) : null}
    </Card>
  );

  const detailsSection = (
    <Card style={styles.card}>
      <SectionHeader title="Datos del producto" styles={styles} />
      <Text style={styles.reviewHint}>
        {canPublish
          ? "La ficha se publicará en tu tienda. Al terminar podrás poner el precio y las existencias."
          : "Tu rol permite preparar la ficha y enviarla a revisión. Consulta el estado en Productos."}
      </Text>
      <Field label="Nombre" counter={`${title.length}/120`} styles={styles}>
        <TextInput
          value={title}
          onChangeText={setTitle}
          maxLength={120}
          placeholder="Ej.: Camiseta deportiva de tirantes"
          placeholderTextColor={theme.placeholderText}
          accessibilityLabel="Nombre del producto"
          style={styles.input}
        />
      </Field>
      {categoryOptions.length ? (
        <CategoryPicker
          label="Categoría"
          categories={categoryOptions}
          value={categoryId}
          onChange={setCategoryId}
        />
      ) : (
        <Field label="Tipo" optional styles={styles}>
          <TextInput
            value={category}
            onChangeText={setCategory}
            maxLength={60}
            placeholder="Ej.: Ropa deportiva"
            placeholderTextColor={theme.placeholderText}
            accessibilityLabel="Tipo de producto"
            style={styles.input}
          />
        </Field>
      )}
      {family ? (
        <View style={styles.field}>
          <Text style={styles.label}>
            Características · {family.name}
            {family.fields.some((field) => field.required) ? null : (
              <Text style={styles.optional}> · opcional</Text>
            )}
          </Text>
          <Text style={styles.optional}>
            Ayudan a encontrar y comparar el producto en la Tienda.
          </Text>
          {ai?.allowed && ai.describe && aiLeft > 0 && title.trim() ? (
            <Button
              title={aiBusy === "specs" ? "La IA está leyendo la ficha…" : "Sugerir con IA"}
              loading={aiBusy === "specs"}
              disabled={Boolean(aiBusy)}
              variant="secondary"
              onPress={() => void suggestSpecifications()}
            />
          ) : null}
          {specNotice ? (
            <Text accessibilityRole="alert" style={styles.aiNotice}>
              {specNotice}
            </Text>
          ) : null}
          <SpecificationFields
            fields={family.fields}
            values={specValues}
            suggested={suggestedSpecs}
            onChange={(key, value) => {
              setSpecValues((current) => ({ ...current, [key]: value }));
              setSuggestedSpecs((current) => current.filter((item) => item !== key));
            }}
          />
        </View>
      ) : null}
      {brandValues.length ? (
        <Field label="Marca" optional styles={styles}>
          <TextInput
            value={brandQuery}
            onChangeText={setBrandQuery}
            placeholder="Buscar marca"
            placeholderTextColor={theme.placeholderText}
            accessibilityLabel="Buscar marca"
            style={styles.input}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
            <PillGroup
              accessibilityLabel="Marca"
              value={brandValueId ?? "__none__"}
              onChange={(value) => {
                setBrandValueId(value === "__none__" ? null : value);
                if (value === "__none__") setBrand("");
              }}
              options={[
                { value: "__none__", label: "Sin marca" },
                ...brandValues
                  .filter(
                    (v) =>
                      !brandQuery.trim() ||
                      v.name.toLowerCase().includes(brandQuery.trim().toLowerCase()),
                  )
                  .slice(0, 30)
                  .map((v) => ({ value: v.id, label: v.name })),
              ]}
            />
          </ScrollView>
        </Field>
      ) : null}
    </Card>
  );

  const descriptionSection = (
    <Card style={styles.card}>
      <SectionHeader title="Descripción" styles={styles} />
      <TextInput
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={5000}
        textAlignVertical="top"
        placeholder="Material, medidas, uso, cuidados… Solo datos que puedas confirmar."
        placeholderTextColor={theme.placeholderText}
        accessibilityLabel="Descripción"
        style={[styles.input, styles.multiline, isWideWeb && styles.desktopMultiline]}
      />
      <View style={styles.helper}>
        <View style={styles.helperHead}>
          <Icon name="sliders" size={16} color={theme.action} />
          <Text style={styles.helperTitle}>Ayuda para escribir</Text>
          {isWideWeb && (canDescribe || canResearch) ? (
            <Pressable
              accessibilityRole="button"
              aria-expanded={showAiHelp}
              onPress={() => setShowAiHelp((open) => !open)}
              style={styles.aiHelpAction}
            >
              <Text style={styles.link}>Cómo funciona la IA</Text>
            </Pressable>
          ) : null}
        </View>
        <PillGroup
          accessibilityLabel="Estilo del texto"
          value={tone}
          onChange={setTone}
          options={TONE_OPTIONS}
        />
        {canDescribe ? (
          <>
            <Button
              icon="send"
              title={aiBusy === "describe" ? "La IA está escribiendo…" : "Sugerir con IA"}
              loading={aiBusy === "describe"}
              disabled={!title.trim() || !!aiBusy}
              onPress={() => void suggestWithAi()}
            />
            {!isWideWeb || showAiHelp ? (
              <Text style={styles.hint}>
                Mira la portada y los datos de la ficha. Lo que escribas en la descripción se usa
                como datos confirmados. Quedan {aiLeft} usos este mes.
              </Text>
            ) : null}
          </>
        ) : null}
        {canResearch ? (
          <>
            <Button
              icon="search"
              variant="secondary"
              title={aiBusy === "research" ? "Buscando en internet…" : "Buscar datos en internet"}
              loading={aiBusy === "research"}
              disabled={!title.trim() || !!aiBusy}
              onPress={() => void searchWeb()}
            />
            {!isWideWeb || showAiHelp ? (
              <Text style={styles.hint}>
                Busca el producto en internet con su nombre, marca y tipo (sin tus notas) y muestra
                las páginas de donde sale cada dato. Tú decides cuáles añadir. Cuenta como un uso.
              </Text>
            ) : null}
          </>
        ) : null}
        <Pressable
          onPress={() =>
            setDescription(buildProductCopyDraft({ name: title, brand, category, tone }))
          }
          disabled={!title.trim()}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.textAction,
            !title.trim() && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.link}>
            {canDescribe
              ? "O montar un texto básico con nombre, marca y tipo"
              : "Montar un texto básico con nombre, marca y tipo"}
          </Text>
        </Pressable>
        {isWideWeb && (canDescribe || canResearch) && !title.trim() ? (
          <Text style={styles.hint}>Escribe el nombre para activar la IA.</Text>
        ) : null}
        {aiNotice ? (
          <Text accessibilityRole="alert" style={styles.aiNotice}>
            {aiNotice}
          </Text>
        ) : null}
      </View>
      {research ? (
        <View style={styles.suggestion}>
          <Text style={styles.suggestionLabel}>
            {research.searched
              ? `Se buscó en internet: «${research.query}»`
              : "No se encontró nada en internet"}
          </Text>
          <Text style={styles.suggestionText}>{research.note}</Text>
          {research.facts.map((fact, index) => (
            <View key={`${index}-${fact.text}`} style={styles.fact}>
              <Text style={styles.suggestionText}>
                {fact.text} <Text style={styles.hint}>[fuente {fact.source}]</Text>
              </Text>
              <Button
                variant="secondary"
                title={addedFacts.includes(index) ? "Añadido" : "Añadir a la descripción"}
                disabled={addedFacts.includes(index)}
                onPress={() => addFact(index, fact.text)}
              />
            </View>
          ))}
          {research.sources.length ? (
            <View style={styles.fact}>
              <Text style={styles.suggestionLabel}>Fuentes · ábrelas para comprobar</Text>
              {research.sources.map((source, index) => (
                <Pressable
                  key={source.url}
                  onPress={() => {
                    if (/^https?:\/\//.test(source.url)) void Linking.openURL(source.url);
                  }}
                  accessibilityRole="link"
                  accessibilityLabel={`Fuente ${index + 1}: ${source.title}`}
                  style={styles.textAction}
                >
                  <Text style={styles.link} numberOfLines={2}>
                    {index + 1}. {source.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Pressable
            onPress={() => setResearch(null)}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.mutedLink}>Cerrar resultados</Text>
          </Pressable>
        </View>
      ) : null}
      {suggestion ? (
        <View style={styles.suggestion}>
          <Text style={styles.suggestionLabel}>Propuesta de la IA · revisa antes de usar</Text>
          <Text style={styles.suggestionTitle}>{suggestion.title}</Text>
          <Text style={styles.suggestionText}>{suggestion.description}</Text>
          {review.length ? (
            <Text accessibilityRole="alert" style={styles.aiNotice}>
              Revisa antes de usar: la propuesta añade datos que no están en tu ficha (
              {review.map((item) => `${item.rule}: ${item.detail}`).join("; ")}).
            </Text>
          ) : null}
          <View style={styles.row}>
            <Button
              variant="secondary"
              title="Usar nombre"
              onPress={() => setTitle(suggestion.title)}
              style={styles.flex}
            />
            <Button
              title="Usar texto"
              onPress={() => setDescription(suggestion.description)}
              style={styles.flex}
            />
          </View>
          <Pressable
            onPress={() => setSuggestion(null)}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.mutedLink}>Descartar propuesta</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );

  const variantSection = (
    <Card style={styles.card}>
      {isWideWeb ? (
        <Pressable
          accessibilityRole="button"
          aria-expanded={showVariant}
          onPress={() => setShowVariant((open) => !open)}
          style={({ pressed }) => [styles.variantToggle, pressed && styles.pressed]}
        >
          <Text style={styles.sectionTitle}>Variante</Text>
          <Icon name={showVariant ? "chevronUp" : "chevronDown"} size={18} color={theme.muted} />
        </Pressable>
      ) : (
        <SectionHeader title="Variante" styles={styles} />
      )}
      {(!isWideWeb || showVariant) && (
        <>
          {sizeAttributes.length ? (
            <>
              <Text style={styles.hint}>
                Si el producto tiene tallas, elige el tipo y marca las que vendes: cada talla será
                una variante con su precio y existencias.
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
                <PillGroup
                  accessibilityLabel="Tipo de talla"
                  value={sizeAttributeId ?? "__none__"}
                  onChange={(value) => {
                    setSizeAttributeId(value === "__none__" ? null : value);
                    setSizeValueIds([]);
                  }}
                  options={[
                    { value: "__none__", label: "Sin tallas" },
                    ...sizeAttributes.map((a) => ({ value: a.id, label: a.name })),
                  ]}
                />
              </ScrollView>
              {sizeAttribute ? (
                <View style={styles.sizeGrid}>
                  {activeValues(sizeAttribute).map((value) => {
                    const on = sizeValueIds.includes(value.id);
                    return (
                      <Pressable
                        key={value.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={`Talla ${value.name}`}
                        onPress={() =>
                          setSizeValueIds(
                            on
                              ? sizeValueIds.filter((id) => id !== value.id)
                              : [...sizeValueIds, value.id],
                          )
                        }
                        style={[
                          styles.sizeChip,
                          {
                            borderColor: on ? theme.action : theme.border,
                            backgroundColor: on ? theme.action : theme.surface,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.sizeText, { color: on ? theme.onAction : theme.text }]}
                        >
                          {value.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.hint}>
              Todavía no hay tipos de talla. Este producto tendrá una sola variante.
            </Text>
          )}
          <View style={styles.row}>
            {sizeValueIds.length ? null : (
              <Field label="Nombre" optional styles={styles} flex>
                <TextInput
                  value={variantTitle}
                  onChangeText={setVariantTitle}
                  maxLength={120}
                  placeholder="Única"
                  placeholderTextColor={theme.placeholderText}
                  accessibilityLabel="Nombre de la variante"
                  style={styles.input}
                />
              </Field>
            )}
            <Field label="SKU" optional styles={styles} flex>
              <TextInput
                value={sku}
                onChangeText={setSku}
                maxLength={100}
                autoCapitalize="characters"
                placeholder="AGS-0001"
                placeholderTextColor={theme.placeholderText}
                accessibilityLabel="SKU"
                style={styles.input}
              />
            </Field>
          </View>
        </>
      )}
    </Card>
  );

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, isWideWeb && styles.desktopContent]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Phones show «Nuevo producto» in the app header; the page title is for wide browsers. */}
        {isWideWeb ? (
          <View style={styles.desktopHeading}>
            <LargeTitle title="Nuevo producto" />
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Volver a productos"
              style={styles.back}
            >
              <Icon name="arrowLeft" size={18} color={theme.action} />
              <Text style={styles.link}>Productos</Text>
            </Pressable>
          </View>
        ) : null}
        {error ? (
          <View accessibilityRole="alert" style={styles.errorBox}>
            <Icon name="alert" size={18} color={theme.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {draftOffer ? (
          <Card style={styles.card}>
            <Text style={styles.draftTitle}>Tienes un borrador sin terminar</Text>
            <Text style={styles.draftText}>
              {draftOffer.title.trim() ? `«${draftOffer.title.trim()}» · ` : ""}
              guardado en este dispositivo {draftAge(draftOffer.saved_at)}.
            </Text>
            <View style={styles.draftActions}>
              <Button title="Recuperar borrador" onPress={restoreDraft} />
              <Button title="Empezar de cero" variant="secondary" onPress={discardDraft} />
            </View>
          </Card>
        ) : null}

        {isWideWeb ? (
          <View style={styles.desktopColumns}>
            {threeColumns ? (
              <>
                <View style={styles.photoColumn}>
                  {photosSection}
                  {variantSection}
                </View>
                <View style={styles.column}>{detailsSection}</View>
                <View style={[styles.column, styles.descriptionColumn]}>{descriptionSection}</View>
              </>
            ) : (
              <>
                <View style={styles.column}>
                  {photosSection}
                  {detailsSection}
                </View>
                <View style={[styles.column, styles.descriptionColumn]}>
                  {descriptionSection}
                  {variantSection}
                </View>
              </>
            )}
          </View>
        ) : (
          <>
            {photosSection}
            {detailsSection}
            {descriptionSection}
            {variantSection}
          </>
        )}
      </ScrollView>

      {/* Sticky footer: readiness at a glance and the single primary action. */}
      <View style={[styles.footer, { paddingBottom: Math.max(14, bottom + 8) }]}>
        <View style={[styles.footerContent, isWideWeb && styles.desktopFooter]}>
          <View style={styles.checklist} accessibilityLabel="Estado de la ficha">
            {checklist.map((item) => (
              <View key={item.label} style={styles.checkItem}>
                <Icon
                  name={item.ok ? "check" : "minus"}
                  size={14}
                  color={item.ok ? theme.successText : theme.muted}
                />
                <Text style={[styles.checkText, item.ok && styles.checkTextOk]}>{item.label}</Text>
              </View>
            ))}
          </View>
          <Button
            title={
              canPublish
                ? saving
                  ? "Publicando…"
                  : "Publicar ficha"
                : saving
                  ? "Enviando…"
                  : "Enviar a revisión"
            }
            style={isWideWeb && styles.desktopSubmit}
            loading={saving}
            disabled={saving || preparing || !title.trim()}
            onPress={() => void submit()}
          />
        </View>
      </View>

      <BottomSheet
        visible={!!cutout}
        onClose={() => setCutout(null)}
        title={cutout?.studio ? "¿Usar la portada de estudio?" : "¿Usar la foto sin fondo?"}
        footer={
          <View style={styles.row}>
            <Button
              variant="secondary"
              title="No, mantener"
              onPress={() => setCutout(null)}
              style={styles.flex}
            />
            <Button
              title={cutout?.studio ? "Usar portada" : "Usar sin fondo"}
              onPress={() => {
                if (!cutout) return;
                setPhotos((current) =>
                  current.map((photo, i) =>
                    i === cutout.index && photo.url === cutout.original
                      ? { uri: cutout.url, url: cutout.url }
                      : photo,
                  ),
                );
                setCutout(null);
              }}
              style={styles.flex}
            />
          </View>
        }
      >
        {cutout ? (
          <View style={styles.compare}>
            <View style={styles.flex}>
              <Text style={styles.label}>Original</Text>
              <Image
                source={{ uri: cutout.original }}
                style={styles.compareImage}
                resizeMode="contain"
              />
            </View>
            <View style={styles.flex}>
              <Text style={styles.label}>{cutout.studio ? "Estudio" : "Sin fondo"}</Text>
              <Image
                source={{ uri: cutout.url }}
                style={[styles.compareImage, styles.compareCutout]}
                resizeMode="contain"
              />
            </View>
          </View>
        ) : null}
        <Text style={styles.hint}>
          Revisa bordes y textos: la herramienta puede dejar restos o recortar detalles finos.
        </Text>
      </BottomSheet>
    </View>
  );
}

function SectionHeader({
  title,
  hint,
  styles,
}: {
  title: string;
  hint?: string;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
    </View>
  );
}

function Field({
  label,
  optional,
  counter,
  children,
  styles,
  flex,
}: {
  label: string;
  optional?: boolean;
  counter?: string;
  children: React.ReactNode;
  styles: ReturnType<typeof createStyles>;
  flex?: boolean;
}) {
  return (
    <View style={[styles.field, flex && styles.flex]}>
      <View style={styles.fieldHead}>
        <Text style={styles.label}>
          {label}
          {optional ? <Text style={styles.optional}> · opcional</Text> : null}
        </Text>
        {counter ? <Text style={styles.counter}>{counter}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    chipsRow: { marginTop: 8, flexGrow: 0 },
    sizeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, marginBottom: 6 },
    sizeChip: {
      minWidth: 48,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    sizeText: { fontSize: 15, fontWeight: "600" },
    screen: { flex: 1, backgroundColor: theme.background },
    content: {
      padding: 16,
      paddingBottom: 32,
      gap: 14,
      width: "100%",
      maxWidth: 640,
      alignSelf: "center",
    },
    desktopContent: {
      maxWidth: 1440,
      paddingHorizontal: 24,
      paddingTop: 12,
      paddingBottom: 12,
      gap: 10,
    },
    desktopHeading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: 8,
    },
    desktopColumns: { flexDirection: "row", alignItems: "flex-start", gap: 16 },
    photoColumn: { width: 244, gap: 16 },
    column: { flex: 1, minWidth: 0, gap: 16 },
    descriptionColumn: { flex: 1.2 },
    variantToggle: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    back: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
    },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    mutedLink: { color: theme.muted, fontSize: 13 },
    errorBox: {
      flexDirection: "row",
      gap: 10,
      alignItems: "center",
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.errorSoft,
    },
    errorText: { flex: 1, color: theme.error, fontSize: 14, lineHeight: 20 },
    card: { gap: 12, padding: 16 },
    draftTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    draftText: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    draftActions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
    sectionTitle: { color: theme.text, fontSize: 17, fontWeight: "700" },
    sectionHint: { color: theme.muted, fontSize: 13 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    row: { flexDirection: "row", gap: 10 },
    flex: { flex: 1 },
    field: { gap: 6 },
    fieldHead: { flexDirection: "row", justifyContent: "space-between" },
    label: { color: theme.text, fontSize: 13, fontWeight: "600" },
    optional: { color: theme.muted, fontWeight: "400" },
    counter: { color: theme.muted, fontSize: 12 },
    input: { ...theme.field, paddingVertical: 11 },
    multiline: { minHeight: 140, lineHeight: 21 },
    desktopMultiline: { minHeight: 104 },
    desktopDropzone: { aspectRatio: "auto", minHeight: 160, padding: 12 },
    desktopDropIcon: { width: 38, height: 38, marginBottom: 0 },
    inlineDropzone: { minHeight: 92, flexDirection: "row", gap: 12 },
    dropText: { gap: 8, alignItems: "center" },
    centeredText: { textAlign: "center" },
    inlineDropText: { flex: 1, alignItems: "flex-start" },
    inlineDropHint: { textAlign: "left" },
    dropzone: {
      aspectRatio: 4 / 3,
      borderRadius: 14,
      borderWidth: 1.5,
      borderStyle: "dashed",
      borderColor: theme.border,
      backgroundColor: theme.background,
      alignItems: "center",
      justifyContent: "center",
      padding: 20,
      gap: 8,
    },
    dropIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 4,
    },
    dropTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    dropHint: {
      color: theme.muted,
      fontSize: 13,
      lineHeight: 18,
      textAlign: "center",
      maxWidth: 280,
    },
    coverBox: {
      aspectRatio: 1,
      borderRadius: 14,
      overflow: "hidden",
      backgroundColor: palette.white,
      borderWidth: 1,
      borderColor: theme.border,
    },
    coverImage: { width: "100%", height: "100%" },
    pendingBadge: {
      position: "absolute",
      left: 4,
      bottom: 4,
      backgroundColor: theme.surface,
      color: theme.text,
      fontSize: 11,
      fontWeight: "700",
      paddingHorizontal: 5,
      paddingVertical: 2,
      borderRadius: 6,
      overflow: "hidden",
    },
    coverBadge: {
      position: "absolute",
      left: 10,
      top: 10,
      backgroundColor: theme.action,
      color: theme.onAction,
      fontSize: 12,
      fontWeight: "700",
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
      overflow: "hidden",
    },
    coverActions: { position: "absolute", right: 10, bottom: 10, flexDirection: "row", gap: 8 },
    chipAction: {
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: 12,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    chipActionText: { color: palette.white, fontSize: 13, fontWeight: "600" },
    strip: { flexDirection: "row", gap: 10 },
    thumb: {
      width: 72,
      height: 72,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: theme.background,
      borderWidth: 1,
      borderColor: theme.border,
    },
    thumbRemove: {
      position: "absolute",
      right: 4,
      top: 4,
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    addThumb: { alignItems: "center", justifyContent: "center", borderStyle: "dashed", gap: 2 },
    addThumbText: { color: theme.action, fontSize: 11, fontWeight: "600" },
    helper: {
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.background,
    },
    helperHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
    helperTitle: { color: theme.text, fontSize: 14, fontWeight: "700" },
    aiHelpAction: { marginLeft: "auto", minHeight: 36, justifyContent: "center" },
    textAction: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
    aiNotice: { color: theme.text, fontSize: 13, lineHeight: 18 },
    suggestion: {
      gap: 8,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.action,
    },
    fact: { gap: 6, paddingTop: 8 },
    suggestionLabel: { color: theme.muted, fontSize: 12, fontWeight: "600" },
    suggestionTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    suggestionText: { color: theme.text, fontSize: 14, lineHeight: 21 },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      backgroundColor: theme.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    footerContent: { gap: 8 },
    desktopFooter: {
      width: "100%",
      maxWidth: 1392,
      alignSelf: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    desktopSubmit: { minWidth: 220, marginLeft: "auto" },
    checklist: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center" },
    checkItem: { flexDirection: "row", alignItems: "center", gap: 4 },
    checkText: { color: theme.muted, fontSize: 12 },
    checkTextOk: { color: theme.successText, fontWeight: "600" },
    reviewHint: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    pressed: { opacity: 0.7 },
    disabled: { opacity: 0.45 },
    compare: { flexDirection: "row", gap: 10 },
    compareImage: {
      width: "100%",
      aspectRatio: 1,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      marginTop: 6,
    },
    compareCutout: { backgroundColor: palette.white },
    doneCard: { gap: 14, alignItems: "stretch" },
    doneIcon: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
    },
    doneText: { color: theme.text, fontSize: 15, lineHeight: 22 },
  });
