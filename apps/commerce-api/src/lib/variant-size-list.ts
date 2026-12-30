export type SizeList = {
  id: string;
  product_id?: string | null;
  is_active?: boolean;
  is_variant_axis?: boolean;
  metadata?: Record<string, unknown> | null;
  values?: { id?: string; name: string; is_active?: boolean }[];
};

const usable = (list: SizeList | undefined): list is SizeList =>
  !!list &&
  !list.product_id &&
  !!list.is_variant_axis &&
  !!list.is_active &&
  list.metadata?.agestyles_codifier === "size";

/** Historical products have a product-local Talla option, not a global size axis. */
export function localSizes(list: SizeList | undefined, existing: string[], requested: string[]) {
  if (!usable(list)) return null;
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

/** The option Mercur gives a product created without sizes or colours. */
export const DEFAULT_OPTION = "__default__";

type Row = { options?: Record<string, string> };
export type SizePlan = {
  list_id: string;
  list_option_id: string;
  value_ids: string[];
  default_option_ids: string[];
  /** The one it already had, with the size the person said it is. */
  variant?: { id: string; options: Record<string, string> };
};

/**
 * What it takes to sell by sizes a product created without them (AG-272). Null when it already has
 * sizes or colours; throws a Spanish message for what cannot be done.
 */
export function sizePlan(
  options: { id: string; title: string }[],
  variants: { id: string }[],
  list: (SizeList & { name?: string; product_option_id?: string | null }) | undefined,
  update: (Row & { id: string })[],
  add: Row[],
): SizePlan | null {
  if (options.some(({ title }) => title !== DEFAULT_OPTION)) return null;
  const sized = update.filter((row) => row.options);
  if (!sized.length && !add.some((row) => row.options)) return null;
  if (!usable(list) || !list.name || !list.product_option_id)
    throw new Error("Elige un tipo de talla de la lista.");
  const axis = list.name;
  const ids = new Map(
    (list.values ?? []).filter((v) => v.is_active !== false).map((v) => [v.name, v.id]),
  );
  const wanted = [...sized, ...add].map((row) => {
    const entries = Object.entries(row.options ?? {});
    const id = entries.length === 1 && entries[0][0] === axis ? ids.get(entries[0][1]) : undefined;
    if (!id) throw new Error(`Elige una talla de «${axis}» para cada variante.`);
    return id;
  });
  if (variants.length > 1)
    throw new Error("Este producto tiene varias variantes sin talla. Duplícalo para darle tallas.");
  const [only] = variants;
  const own = sized.find(({ id }) => id === only?.id);
  if (only && !own) throw new Error("Indica qué talla es la variante que ya tenías.");
  return {
    list_id: list.id,
    list_option_id: list.product_option_id,
    value_ids: [...new Set(wanted)],
    default_option_ids: options.map(({ id }) => id),
    ...(own
      ? {
          variant: {
            id: own.id,
            options: {
              ...(options.length ? { [DEFAULT_OPTION]: DEFAULT_OPTION } : {}),
              ...own.options,
            },
          },
        }
      : {}),
  };
}
