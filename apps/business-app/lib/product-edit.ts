import type { ProductMediaUpdate } from "./product-media";
import type { VariantOptionValue } from "./variant-options";

export type SellerVariant = {
  id: string;
  title?: string;
  sku?: string | null;
  options?: VariantOptionValue[];
};
export type SellerProduct = {
  id: string;
  title: string;
  handle?: string | null;
  description?: string | null;
  status?: string;
  thumbnail?: string | null;
  variants?: SellerVariant[];
};
export type VariantDraft = { title: string; sku: string };
export type NewVariant = { title: string; sku?: string; options?: Record<string, string> };
export type ProductEdit = {
  title: string;
  description: string;
  media: ProductMediaUpdate;
  drafts: Record<string, VariantDraft>;
  removed: string[];
  added: NewVariant[];
  specifications?: Record<string, string>;
};

export const isDefaultVariant = ({ title }: Pick<SellerVariant, "title">) =>
  !title?.trim() || /^default( variant)?$/i.test(title.trim());

/** Only what changed, as the single request the API expects (AG-177). */
export function productEditBody(item: SellerProduct, edit: ProductEdit) {
  const update = (item.variants ?? []).flatMap((variant) => {
    const draft = edit.drafts[variant.id];
    if (!draft || edit.removed.includes(variant.id)) return [];
    const title = draft.title.trim();
    const sku = draft.sku.trim();
    const change = {
      ...(title !== (variant.title ?? "").trim() ? { title } : {}),
      ...(sku !== (variant.sku ?? "") ? { sku: sku || null } : {}),
    };
    return Object.keys(change).length ? [{ id: variant.id, ...change }] : [];
  });
  const variants = {
    ...(update.length ? { update } : {}),
    ...(edit.added.length ? { add: edit.added } : {}),
    ...(edit.removed.length ? { remove: edit.removed } : {}),
  };
  const title = edit.title.trim();
  return {
    ...edit.media,
    ...(title !== (item.title ?? "").trim() ? { title } : {}),
    ...(edit.description !== (item.description ?? "") ? { description: edit.description } : {}),
    ...(Object.keys(variants).length ? { variants } : {}),
    ...(edit.specifications ? { specifications: edit.specifications } : {}),
  };
}

export const hasEdits = (item: SellerProduct, edit: ProductEdit) =>
  Object.keys(productEditBody(item, edit)).length > 0;
