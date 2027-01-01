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

type Saved = { variant_id: string; price: number | null; available: number | null };
const isSaved = ({ price, stock }: SaleInput, saved: Saved | undefined) =>
  saved?.price === price && (saved.available ?? 0) === (stock ?? 0);

/** Without the first units already written: sent again, the variant would refuse them. */
export const unsavedSales = (sales: SaleInput[], saved: Saved[]) =>
  sales.filter(
    (sale) =>
      !sale.stock ||
      !isSaved(
        sale,
        saved.find(({ variant_id }) => variant_id === sale.variant_id),
      ),
  );

type Sized = { title?: string | null; options?: Record<string, string> };
const sizedKey = ({ title, options = {} }: Sized) =>
  Object.keys(options).length
    ? JSON.stringify(Object.entries(options).sort(([a], [b]) => a.localeCompare(b)))
    : titleKey(title ?? "");

/**
 * The new variants of an edit that is sent again because its answer was lost or a price failed
 * (AG-304): the ones already created are not added twice, only priced if that was missing.
 */
export function splitRepeated(
  add: (NewVariant & { price?: number; stock?: number })[],
  sales: SaleInput[],
  current: (Sized & { id: string })[],
  saved: Saved[],
): { add: NewVariant[]; sales: SaleInput[] } {
  const rest: NewVariant[] = [];
  const unpriced: SaleInput[] = [];
  for (const { price: _price, stock: _stock, ...variant } of add) {
    const sale = sales.find(({ variant_id }) => variant_id === titleKey(variant.title));
    const there = current.find((row) => sizedKey(row) === sizedKey(variant));
    const now = there && saved.find(({ variant_id }) => variant_id === there.id);
    if (there && sales.length && (!now || now.price === null)) {
      if (sale) unpriced.push({ ...sale, variant_id: there.id });
    }
    // With another price or other units it is somebody else's: the edit is refused as repeated.
    else if (!there || !sale || !isSaved(sale, now)) rest.push(variant);
  }
  return { add: rest, sales: unpriced };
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
