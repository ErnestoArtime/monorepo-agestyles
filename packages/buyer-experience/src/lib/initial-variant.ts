type Offered = {
  variant_id: string;
  in_stock?: boolean;
  inventory_quantity?: number;
};
type Variant = {
  id: string;
  options?: { option_id?: string | null; value?: string | null }[] | null;
};

const sellableIds = (offers: Offered[] | null) =>
  new Set(
    (offers ?? [])
      .filter((offer) => offer.in_stock !== false && offer.inventory_quantity !== 0)
      .map((offer) => offer.variant_id),
  );

const optionsOf = (variant: Variant | undefined) =>
  Object.fromEntries(
    (variant?.options ?? []).flatMap(({ option_id, value }) =>
      option_id && value ? [[option_id, value]] : [],
    ),
  );

/**
 * What a product opens with. The variant asked for wins (a cart line, a shared size). Otherwise
 * the buyer chooses: a size already marked was bought by mistake (AG-179), so only the options
 * with a single value come chosen. With nothing left to sell it opens on the first variant, which
 * shows «Agotado» and offers the restock notice (AG-161).
 */
export function initialSelection(
  variants: Variant[] | null | undefined,
  offers: Offered[] | null,
  wanted?: string,
): Record<string, string> {
  const list = variants ?? [];
  const asked = list.find((variant) => variant.id === wanted);
  if (asked) return optionsOf(asked);
  if (list.length <= 1 || (offers && !sellableIds(offers).size)) return optionsOf(list[0]);
  const values = new Map<string, Set<string>>();
  for (const variant of list)
    for (const [option, value] of Object.entries(optionsOf(variant)))
      values.set(option, (values.get(option) ?? new Set()).add(value));
  return Object.fromEntries(
    [...values].flatMap(([option, found]) => (found.size === 1 ? [[option, [...found][0]]] : [])),
  );
}

/**
 * Values of an option that no store can sell with what is already chosen: they are shown, dimmed,
 * instead of letting the buyer find out after choosing them. Unknown stock hides nothing.
 */
export function soldOutValues(
  variants: Variant[] | null | undefined,
  offers: Offered[] | null,
  optionId: string,
  chosen: Record<string, string>,
): Set<string> {
  if (!offers) return new Set();
  const sellable = sellableIds(offers);
  const all = new Set<string>();
  const available = new Set<string>();
  for (const variant of variants ?? []) {
    const options = optionsOf(variant);
    const value = options[optionId];
    if (!value) continue;
    all.add(value);
    const fits = Object.entries(chosen).every(
      ([option, picked]) => option === optionId || options[option] === picked,
    );
    if (fits && sellable.has(variant.id)) available.add(value);
  }
  return new Set([...all].filter((value) => !available.has(value)));
}
