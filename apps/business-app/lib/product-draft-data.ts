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

/** Whether the draft holds anything worth recovering. */
export function hasDraftContent(draft: Omit<ProductDraft, "saved_at">) {
  return Boolean(
    draft.title.trim() ||
    draft.brand.trim() ||
    draft.brandValueId ||
    draft.sku.trim() ||
    draft.variantTitle.trim() ||
    draft.sizeValueIds.length ||
    draft.description.trim() ||
    draft.photos.length ||
    draft.categoryId ||
    Object.values(draft.specValues).some((value) => value.trim()),
  );
}

export function isProductDraft(value: unknown): value is ProductDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.saved_at === "string" &&
    Number.isFinite(Date.parse(draft.saved_at)) &&
    ["title", "brand", "description", "variantTitle", "sku", "tone"].every(
      (k) => typeof draft[k] === "string",
    ) &&
    ["categoryId", "brandValueId", "sizeAttributeId"].every(
      (k) => draft[k] === null || typeof draft[k] === "string",
    ) &&
    typeof draft.showVariant === "boolean" &&
    [draft.photos, draft.sizeValueIds].every(
      (items) => Array.isArray(items) && items.every((item) => typeof item === "string"),
    ) &&
    !!draft.specValues &&
    typeof draft.specValues === "object" &&
    !Array.isArray(draft.specValues) &&
    Object.values(draft.specValues).every((v) => typeof v === "string")
  );
}
