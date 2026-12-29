import type { VariantForm } from "./new-product";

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
  sku: string;
  tone: string;
  photos: string[];
  sizeAttributeId: string | null;
  specValues: Record<string, string>;
  /** Of older versions, which only had sizes. */
  sizeValueIds?: string[];
  /** Marks the creation, so repeating it after a cut does not make the product twice (AG-250). */
  requestId?: string;
  form?: VariantForm;
};

/** Whether the draft holds anything worth recovering. */
export function hasDraftContent(draft: Omit<ProductDraft, "saved_at">) {
  return Boolean(
    draft.title.trim() ||
    draft.brand.trim() ||
    draft.brandValueId ||
    draft.sku.trim() ||
    draft.variantTitle.trim() ||
    draft.sizeValueIds?.length ||
    draft.form?.sizes.length ||
    draft.form?.colors.length ||
    draft.form?.price.trim() ||
    draft.description.trim() ||
    draft.photos.length ||
    draft.categoryId ||
    Object.values(draft.specValues).some((value) => value.trim()),
  );
}

const isText = (value: unknown) => typeof value === "string";
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const isForm = (value: unknown) =>
  isRecord(value) &&
  [value.sizes, value.colors, value.removed].every(isTexts) &&
  typeof value.samePrice === "boolean" &&
  isText(value.price) &&
  isRecord(value.sales) &&
  Object.values(value.sales).every(
    (sale) => isRecord(sale) && isText(sale.price) && isText(sale.stock),
  );

export function isProductDraft(value: unknown): value is ProductDraft {
  if (!isRecord(value)) return false;
  return (
    isText(value.saved_at) &&
    Number.isFinite(Date.parse(value.saved_at as string)) &&
    ["title", "brand", "description", "variantTitle", "sku", "tone"].every((k) =>
      isText(value[k]),
    ) &&
    ["categoryId", "brandValueId", "sizeAttributeId"].every(
      (k) => value[k] === null || isText(value[k]),
    ) &&
    isTexts(value.photos) &&
    (value.sizeValueIds === undefined || isTexts(value.sizeValueIds)) &&
    (value.requestId === undefined || isText(value.requestId)) &&
    (value.form === undefined || isForm(value.form)) &&
    isRecord(value.specValues) &&
    Object.values(value.specValues).every(isText)
  );
}
