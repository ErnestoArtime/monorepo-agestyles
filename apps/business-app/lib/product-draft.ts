import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Local draft of «Nuevo producto» (AG-126): with an unstable connection the seller does not
 * lose what was typed. One draft per store on this device; only photos already uploaded are
 * kept (their public URL), never local files. Nothing goes to the server until «Crear».
 */
export type ProductDraft = {
  saved_at: string;
  title: string;
  brand: string;
  brandValueId: string | null;
  categoryId: string | null;
  description: string;
  variantTitle: string;
  showVariant: boolean;
  sku: string;
  tone: string;
  photos: string[];
  sizeAttributeId: string | null;
  sizeValueIds: string[];
  specValues: Record<string, string>;
};

const key = (sellerId: string) => `agestyles:product-draft:${sellerId}`;

/** Whether the draft holds anything worth recovering. */
export function hasDraftContent(draft: Omit<ProductDraft, "saved_at">) {
  return Boolean(
    draft.title.trim() ||
    draft.description.trim() ||
    draft.photos.length ||
    draft.categoryId ||
    Object.values(draft.specValues).some((value) => value.trim()),
  );
}

export async function loadProductDraft(sellerId: string): Promise<ProductDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(key(sellerId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as ProductDraft;
    return typeof draft?.saved_at === "string" && typeof draft.title === "string" ? draft : null;
  } catch {
    return null;
  }
}

export async function saveProductDraft(sellerId: string, draft: Omit<ProductDraft, "saved_at">) {
  try {
    if (!hasDraftContent(draft)) {
      await AsyncStorage.removeItem(key(sellerId));
      return;
    }
    await AsyncStorage.setItem(
      key(sellerId),
      JSON.stringify({ ...draft, saved_at: new Date().toISOString() }),
    );
  } catch {
    // Storage full or unavailable: the form keeps working without a draft.
  }
}

export async function clearProductDraft(sellerId: string) {
  try {
    await AsyncStorage.removeItem(key(sellerId));
  } catch {
    // Nothing to do.
  }
}

/** «hace 5 min», «hoy a las 10:30», «12 dic» — when the draft was saved. */
export function draftAge(savedAt: string, now = new Date()) {
  const saved = new Date(savedAt);
  const minutes = Math.round((now.getTime() - saved.getTime()) / 60000);
  if (minutes < 1) return "hace un momento";
  if (minutes < 60) return `hace ${minutes} min`;
  if (saved.toDateString() === now.toDateString()) {
    return `hoy a las ${saved.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`;
  }
  return saved.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}
