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
  created_at?: string;
  metadata?: Record<string, unknown> | null;
  thumbnail?: string | null;
  categories?: { id: string; name: string }[] | null;
  variants?: SellerVariant[];
};
export type VariantDraft = {
  title: string;
  sku: string;
  /** Another size or colour for the same variant (AG-249); its title follows. */
  options?: Record<string, string>;
  sizeListId?: string;
};
/** What the store charges and has of a variant; both null when it was never put on sale. */
export type VariantSale = {
  variant_id: string;
  price: number | null;
  available: number | null;
  /** Units promised in open orders. Absent from older API versions. */
  reserved?: number;
  /** No warehouse has a level of it yet (AG-259). Absent from older API versions. */
  needs_entry?: boolean;
  /** Where its stock changes; null with several warehouses. Absent from older API versions. */
  stock_at?: { inventory_item_id: string; location_id: string } | null;
};
export type SaleDraft = { price: string; stock: string };
export type NewVariant = {
  sizeListId?: string;
  title: string;
  sku?: string;
  options?: Record<string, string>;
  /** Its first price and units, as typed; they are saved with the variant (AG-304). */
  price?: string;
  stock?: string;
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
  /** «Te costó», as typed. */
  costs?: Record<string, string>;
};
export type VariantCost = { variant_id: string; amount: number };

export const isDefaultVariant = ({ title }: Pick<SellerVariant, "title">) =>
  !title?.trim() || /^default( variant)?$/i.test(title.trim());

export const priceText = (price: number | null | undefined) =>
  price == null ? "" : String(price).replace(".", ",");
const toNumber = (text: string) => Number(text.trim().replace(",", "."));

/** The first units go with the first price; once there is one, with «Registrar primera entrada». */
export const stockWithPrice = (sale: VariantSale | undefined) =>
  sale?.available == null && sale?.price == null;

/** Prices and first stock typed for the variants that stay. */
export function saleRows(item: SellerProduct, edit: ProductEdit, known: VariantSale[] = []) {
  return (item.variants ?? []).flatMap(({ id }) => {
    const draft = edit.sale?.[id];
    if (!draft || edit.removed.includes(id)) return [];
    const current = known.find((row) => row.variant_id === id);
    const first = stockWithPrice(current);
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

/** What is wrong with the price and the units of the variants being added. */
export function addedProblem(added: NewVariant[]): string | null {
  for (const { title, price = "", stock = "" } of added) {
    if (!price.trim() && stock.trim()) return `Escribe también el precio de «${title}».`;
    const problem = price.trim() ? saleProblem([addedSale({ price, stock })]) : null;
    if (problem) return `${title}: ${problem.charAt(0).toLowerCase()}${problem.slice(1)}`;
  }
  return null;
}
const addedSale = ({ price = "", stock = "" }: Pick<NewVariant, "price" | "stock">) => ({
  variant_id: "",
  price: toNumber(price),
  ...(stock.trim() ? { stock: toNumber(stock) } : {}),
});
/** What the server adds. */
export const addedRows = (added: NewVariant[]) =>
  added.map(({ sizeListId: _list, price, stock, ...row }) => {
    const { variant_id: _id, ...sale } = addedSale({ price, stock });
    return price?.trim() ? { ...row, ...sale } : row;
  });

/** The costs typed for the variants that stay; empty removes the one there was. */
export function costRows(item: SellerProduct, edit: ProductEdit, known: VariantCost[] = []) {
  return (item.variants ?? []).flatMap(({ id }) => {
    const typed = edit.costs?.[id]?.trim();
    if (typed === undefined || edit.removed.includes(id)) return [];
    if (typed === priceText(known.find((row) => row.variant_id === id)?.amount)) return [];
    return [{ variant_id: id, amount: typed ? toNumber(typed) : null }];
  });
}

export function costProblem(rows: ReturnType<typeof costRows>): string | null {
  return rows.some(
    ({ amount }) =>
      amount !== null &&
      (!(amount >= 0 && amount <= 1_000_000) ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6),
  )
    ? "Escribe en «Te costó» un importe entre 0 y 1.000.000, con dos decimales como máximo."
    : null;
}

/** What is left of a price after its cost, and how much of the price it is. */
export function profit(price: number | string | null | undefined, cost: string | number | null) {
  const amount = typeof price === "string" ? (price.trim() ? toNumber(price) : NaN) : price;
  const paid = typeof cost === "string" ? (cost.trim() ? toNumber(cost) : NaN) : cost;
  if (amount == null || paid == null || !(amount > 0) || !(paid >= 0)) return null;
  return {
    amount: Math.round((amount - paid) * 100) / 100,
    percent: Math.round(((amount - paid) / amount) * 100),
  };
}

/** Only what changed, as the single request the API expects (AG-177). */
export function productEditBody(
  item: SellerProduct,
  edit: ProductEdit,
  known?: VariantSale[],
  knownCosts?: VariantCost[],
) {
  const costs = costRows(item, edit, knownCosts);
  const sale = saleRows(item, edit, known);
  const update = (item.variants ?? []).flatMap((variant) => {
    const draft = edit.drafts[variant.id];
    if (!draft || edit.removed.includes(variant.id)) return [];
    const title = draft.title.trim();
    const sku = draft.sku.trim();
    const change = {
      ...(draft.options
        ? { options: draft.options }
        : title !== (variant.title ?? "").trim()
          ? { title }
          : {}),
      ...(sku !== (variant.sku ?? "") ? { sku: sku || null } : {}),
    };
    return Object.keys(change).length ? [{ id: variant.id, ...change }] : [];
  });
  const sizeListId = [
    ...edit.added,
    ...Object.entries(edit.drafts).flatMap(([id, draft]) =>
      draft.options && !edit.removed.includes(id) ? [draft] : [],
    ),
  ].find((v) => v.sizeListId)?.sizeListId;
  const variants = {
    ...(sizeListId ? { size_list_id: sizeListId } : {}),
    ...(update.length ? { update } : {}),
    ...(edit.added.length ? { add: addedRows(edit.added) } : {}),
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
    ...(costs.length ? { costs } : {}),
  };
}

export const hasEdits = (
  item: SellerProduct,
  edit: ProductEdit,
  known?: VariantSale[],
  knownCosts?: VariantCost[],
) => Object.keys(productEditBody(item, edit, known, knownCosts)).length > 0;
