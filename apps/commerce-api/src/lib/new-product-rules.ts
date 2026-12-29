import { MAX_NEW_VARIANTS } from "./color-rules";
import { parseSale, type SaleInput } from "./product-sale-rules";

/** Pure rules of creating a product with all its variants and their prices (AG-250). */
export type NewSale = { title: string; price: number; stock?: number };
type NewVariant = { title: string; sku?: string; options?: Record<string, string> };

export const titleKey = (title: string) => title.trim().toLowerCase();

/** What is wrong with the variants, before anything is created; null when they can go. */
export function newVariantsProblem(variants: NewVariant[], sales: NewSale[]): string | null {
  if (variants.length > MAX_NEW_VARIANTS)
    return `Un producto puede tener hasta ${MAX_NEW_VARIANTS} variantes.`;
  const titles = variants.map(({ title }) => titleKey(title));
  if (new Set(titles).size !== titles.length) return "Hay dos variantes iguales.";
  const skus = variants.flatMap(({ sku }) => (sku ? [sku] : []));
  const repeated = skus.find((sku, index) => skus.indexOf(sku) !== index);
  if (repeated) return `El SKU «${repeated}» aparece dos veces.`;
  if (sales.some(({ title }) => !titles.includes(titleKey(title))))
    return "Uno de los precios no corresponde a ninguna variante.";
  return null;
}

/** Checks the prices with the rules of the sheet, each one by the title of its variant. */
export function checkNewSales(sales: NewSale[]) {
  const rows = sales.map(({ title, ...sale }) => ({ variant_id: titleKey(title), ...sale }));
  return parseSale(
    rows,
    [...new Set(rows.map(({ variant_id }) => variant_id))].map((id) => ({ id })),
  );
}

/** Only what is missing: a price already there is not touched on a repeated attempt. */
export function pendingSales(
  sales: SaleInput[],
  created: { id: string; title?: string | null }[],
  current: { variant_id: string; price: number | null }[],
): SaleInput[] {
  const unpriced = new Set(
    current.filter(({ price }) => price === null).map(({ variant_id }) => variant_id),
  );
  return created.flatMap(({ id, title }) => {
    const sale = sales.find(({ variant_id }) => variant_id === titleKey(title ?? ""));
    return sale && unpriced.has(id) ? [{ ...sale, variant_id: id }] : [];
  });
}
