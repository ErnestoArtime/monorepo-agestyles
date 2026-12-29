import type { VariantSale } from "./product-edit";

/**
 * Units of a warehouse that can still be sold: what open orders hold is there, but it is not for
 * sale. The sheet, the shop and the notices count the same. Null when it is not known.
 */
export function freeUnits(level: {
  stocked_quantity?: number | null;
  reserved_quantity?: number | null;
}): number | null {
  if (level.stocked_quantity == null) return null;
  return Math.max(0, Number(level.stocked_quantity) - Number(level.reserved_quantity ?? 0));
}

/** Units typed for each variant in the sheet (AG-238), not saved yet. */
export type StockDrafts = Record<string, string>;
export type StockChange = {
  variant_id: string;
  inventory_item_id: string;
  location_id: string;
  type: "alta" | "baja";
  quantity: number;
};

export const MAX_UNITS = 100_000;

/** Digits only, as the number keyboard of some phones also has commas and signs. */
export const unitsText = (text: string) =>
  text
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 6);

/** The text after pressing «−» or «+». */
export function stepUnits(draft: string | undefined, available: number, step: 1 | -1) {
  const current = draft === undefined || draft === "" ? available : Number(draft);
  return String(Math.min(MAX_UNITS, Math.max(0, current + step)));
}

/**
 * What to record, as units that come in or go out and never as the final number: if one is sold
 * while the store is counting, the sale is not undone. An empty field changes nothing.
 */
export function stockChanges(rows: VariantSale[], drafts: StockDrafts): StockChange[] {
  return rows.flatMap(({ variant_id, available, stock_at }) => {
    const text = drafts[variant_id];
    if (!text || !stock_at || available == null) return [];
    const delta = Math.min(MAX_UNITS, Number(text)) - available;
    return delta
      ? [
          {
            variant_id,
            ...stock_at,
            type: delta > 0 ? ("alta" as const) : ("baja" as const),
            quantity: Math.abs(delta),
          },
        ]
      : [];
  });
}
