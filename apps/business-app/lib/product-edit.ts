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
  categories?: { id: string; name: string }[] | null;
  variants?: SellerVariant[];
};
export type VariantDraft = { title: string; sku: string };
/** What the store charges and has of a variant; both null when it was never put on sale. */
export type VariantSale = {
  variant_id: string;
  price: number | null;
  available: number | null;
  /** Where its stock changes; null with several warehouses. Absent from older API versions. */
  stock_at?: { inventory_item_id: string; location_id: string } | null;
};
export type SaleDraft = { price: string; stock: string };
export type NewVariant = {
  sizeListId?: string;
  title: string;
  sku?: string;
  options?: Record<string, string>;
};
export type ProductEdit = {
  title: string;
  description: string;
  media: ProductMediaUpdate;
  drafts: Record<string, VariantDraft>;
  removed: string[];
  added: NewVariant[];
  specifications?: Record<string, string>;
  sale?: Record<string, SaleDraft>;
};

export const isDefaultVariant = ({ title }: Pick<SellerVariant, "title">) =>
  !title?.trim() || /^default( variant)?$/i.test(title.trim());

export const priceText = (price: number | null | undefined) =>
  price == null ? "" : String(price).replace(".", ",");
const toNumber = (text: string) => Number(text.trim().replace(",", "."));

/** Prices and first stock typed for the variants that stay. */
export function saleRows(item: SellerProduct, edit: ProductEdit, known: VariantSale[] = []) {
  return (item.variants ?? []).flatMap(({ id }) => {
    const draft = edit.sale?.[id];
    if (!draft || edit.removed.includes(id)) return [];
    const current = known.find((row) => row.variant_id === id);
    const first = current?.available == null;
    const price = draft.price.trim();
    const stock = first ? draft.stock.trim() : "";
    if (price === priceText(current?.price) && !stock) return [];
    return [
      { variant_id: id, price: toNumber(price), ...(stock ? { stock: toNumber(stock) } : {}) },
    ];
  });
}

/** What is wrong with a typed price or stock, in the words of the sheet; null when it can go. */
export function saleProblem(rows: ReturnType<typeof saleRows>): string | null {
  for (const { price, stock } of rows) {
    if (
      !(price >= 0.01 && price <= 1_000_000) ||
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-6
    )
      return "Escribe un precio entre 0,01 y 1.000.000, con dos decimales como máximo.";
    if (stock !== undefined && (!Number.isSafeInteger(stock) || stock < 0 || stock > 100_000))
      return "Las existencias deben ser un número entero entre 0 y 100.000.";
  }
  return null;
}

/** Only what changed, as the single request the API expects (AG-177). */
export function productEditBody(item: SellerProduct, edit: ProductEdit, known?: VariantSale[]) {
  const sale = saleRows(item, edit, known);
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
  const sizeListId = edit.added.find((v) => v.sizeListId)?.sizeListId;
  const variants = {
    ...(sizeListId ? { size_list_id: sizeListId } : {}),
    ...(update.length ? { update } : {}),
    ...(edit.added.length ? { add: edit.added.map(({ sizeListId: _list, ...row }) => row) } : {}),
    ...(edit.removed.length ? { remove: edit.removed } : {}),
  };
  const title = edit.title.trim();
  return {
    ...edit.media,
    ...(title !== (item.title ?? "").trim() ? { title } : {}),
    ...(edit.description !== (item.description ?? "") ? { description: edit.description } : {}),
    ...(Object.keys(variants).length ? { variants } : {}),
    ...(edit.specifications ? { specifications: edit.specifications } : {}),
    ...(sale.length ? { sale } : {}),
  };
}

export const hasEdits = (item: SellerProduct, edit: ProductEdit, known?: VariantSale[]) =>
  Object.keys(productEditBody(item, edit, known)).length > 0;
