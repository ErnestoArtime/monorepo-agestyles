export type SizeList = {
  id: string;
  product_id?: string | null;
  is_active?: boolean;
  is_variant_axis?: boolean;
  metadata?: Record<string, unknown> | null;
  values?: { name: string; is_active?: boolean }[];
};

/** Historical products have a product-local Talla option, not a global size axis. */
export function localSizes(list: SizeList | undefined, existing: string[], requested: string[]) {
  if (
    !list ||
    list.product_id ||
    !list.is_variant_axis ||
    !list.is_active ||
    list.metadata?.agestyles_codifier !== "size"
  )
    return null;
  const allowed = new Set(list.values?.filter((v) => v.is_active !== false).map((v) => v.name));
  if (
    !existing.every((value) => allowed.has(value)) ||
    !requested.every((value) => allowed.has(value))
  )
    return null;
  return [...new Set(requested)]
    .filter((value) => !existing.includes(value))
    .map((value) => ({ value }));
}
