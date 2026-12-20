import AsyncStorage from "@react-native-async-storage/async-storage";

import { hasDraftContent, isProductDraft, type ProductDraft } from "./product-draft-data";
export type { ProductDraft } from "./product-draft-data";

const key = (sellerId: string) => `agestyles:product-draft:${sellerId}`;

export async function loadProductDraft(sellerId: string): Promise<ProductDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(key(sellerId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as unknown;
    return isProductDraft(draft) ? draft : null;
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
