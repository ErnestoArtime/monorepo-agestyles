export type VariantOptionValue = {
  value: string;
  option?: { title?: string | null } | null;
};

export type VariantOptionSource = { options?: VariantOptionValue[] | null };
export type VariantAxis = { title: string; values: string[] };

const SIZES = ["xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "xxxl", "3xl", "4xl", "5xl"];

/** Clothing sizes from small to large, numbers by value and the rest alphabetically. */
function compareValues(left: string, right: string): number {
  const [a, b] = [left, right].map((value) => SIZES.indexOf(value.trim().toLowerCase()));
  if (a >= 0 && b >= 0) return a - b;
  return left.localeCompare(right, "es", { numeric: true });
}

type Named = { id: string; title?: string };
/** Sizes from small to large and then colours: the order buyers expect (AG-249). */
export function sortVariants<T extends Named>(
  variants: readonly T[],
  options?: ReadonlyMap<string, Record<string, string>>,
): T[] {
  const isSize = (part: string) =>
    SIZES.includes(part.toLowerCase()) || /^(?:MX\s*)?\d+(?:[.,]\d+)?$/i.test(part);
  const key = (variant: T) => {
    const own = Object.entries(options?.get(variant.id) ?? {});
    return own.length
      ? own.sort(([a], [b]) => Number(/^talla/i.test(b)) - Number(/^talla/i.test(a)))
      : (variant.title ?? "")
          .split("/")
          .map((part) => ["", part.trim()] as const)
          .sort((a, b) => Number(isSize(b[1])) - Number(isSize(a[1])));
  };
  return [...variants].sort((a, b) => {
    const [left, right] = [key(a), key(b)];
    for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
      const order = compareValues(left[i][1], right[i][1]);
      if (order) return order;
    }
    return left.length - right.length;
  });
}

/** What a variant is called: its real size and colour, in the order its title had. */
export function optionsName(title: string | undefined, options: Record<string, string> = {}) {
  const values = Object.values(options);
  const parts = (title ?? "").split("/").map((part) => part.trim());
  if (!values.length) return title ?? "";
  const place = (value: string) => (parts.includes(value) ? parts.indexOf(value) : parts.length);
  return values.sort((a, b) => place(a) - place(b)).join(" / ");
}

/** Chooses one value and drops the later ones that would repeat a variant. */
export function chooseValue(
  axes: VariantAxis[],
  selected: Record<string, string>,
  index: number,
  value: string,
  existing: VariantOptionSource[],
  added: { options?: Record<string, string> }[],
) {
  const next: Record<string, string> = { ...selected, [axes[index].title]: value };
  for (let i = index + 1; i < axes.length; i += 1) {
    const { title } = axes[i];
    if (next[title] && !remainingValues(axes, i, next, existing, added).includes(next[title]))
      delete next[title];
  }
  return next;
}

/** Whether every combination of the options already has its variant. */
export function hasEveryCombination(variants: VariantOptionSource[], axes: VariantAxis[]): boolean {
  const total = axes.reduce((count, axis) => count * axis.values.length, 1);
  const existing = new Set(
    variants.map((variant) =>
      combinationKey(
        Object.fromEntries(
          (variant.options ?? []).map(({ option, value }) => [option?.title ?? "", value]),
        ),
      ),
    ),
  );
  return axes.length > 0 && existing.size >= total;
}

export function deriveVariantAxes(variants: VariantOptionSource[]): VariantAxis[] {
  const valuesByAxis = new Map<string, Set<string>>();
  for (const variant of variants) {
    for (const option of variant.options ?? []) {
      const title = option.option?.title?.trim();
      const value = option.value?.trim();
      // Mercur gives a product without sizes an internal option with this name.
      if (!title || !value || title === "__default__") continue;
      const values = valuesByAxis.get(title) ?? new Set<string>();
      values.add(value);
      valuesByAxis.set(title, values);
    }
  }

  return [...valuesByAxis.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([title, values]) => ({
      title,
      values: [...values].sort(compareValues),
    }));
}

/** The product's axes with every value of their marketplace list, in the list's order. */
export function withListedValues(axes: VariantAxis[], lists: VariantAxis[]): VariantAxis[] {
  return axes.map((axis) => {
    const list = lists.find(({ title }) => title === axis.title);
    return list ? { ...axis, values: [...new Set([...list.values, ...axis.values])] } : axis;
  });
}

function combinationKey(options: Record<string, string>): string {
  return JSON.stringify(
    Object.entries(options).sort(([left], [right]) => left.localeCompare(right)),
  );
}

export function hasVariantCombination(
  variants: VariantOptionSource[],
  options: Record<string, string>,
): boolean {
  const expectedKey = combinationKey(options);
  return variants.some((variant) => {
    const existing = Object.fromEntries(
      (variant.options ?? [])
        .filter((option) => option.option?.title && option.value)
        .map((option) => [option.option!.title!, option.value]),
    );
    return combinationKey(existing) === expectedKey;
  });
}

/** Products without option axes can have at most one indistinguishable default variant. */
export function canAddDefaultVariant(variants: VariantOptionSource[]): boolean {
  return variants.length === 0;
}

/**
 * Whether a product created without sizes can still get them (AG-272): with one variant at most,
 * whose size the person says.
 */
export function canGetSizes(variants: VariantOptionSource[]): boolean {
  return variants.length <= 1 && !deriveVariantAxes(variants).length;
}

/** Only show values which can still lead to an unused combination, including staged rows. */
export function remainingValues(
  axes: VariantAxis[],
  index: number,
  selected: Record<string, string>,
  existing: VariantOptionSource[],
  added: { options?: Record<string, string> }[],
) {
  const prefix = axes.slice(0, index);
  if (prefix.some((axis) => !selected[axis.title])) return [];
  const rows = [
    ...existing.map((variant) =>
      Object.fromEntries((variant.options ?? []).map((o) => [o.option?.title, o.value])),
    ),
    ...added.map((v) => v.options ?? {}),
  ];
  const rest = axes.slice(index + 1);
  const combinations = rest.reduce((n, a) => n * a.values.length, 1);
  return axes[index].values.filter((value) => {
    const used = new Set(
      rows
        .filter(
          (row) =>
            row[axes[index].title] === value &&
            prefix.every((a) => row[a.title] === selected[a.title]) &&
            rest.every((a) => a.values.includes(row[a.title])),
        )
        .map((row) => JSON.stringify(rest.map((a) => row[a.title]))),
    );
    return used.size < combinations;
  });
}

export function sizeChoices(
  values: string[],
  lists: { id: string; name: string; values: string[] }[],
) {
  return lists.filter(
    (list) => list.values.length && values.every((value) => list.values.includes(value)),
  );
}

const isSizeAxis = (title: string) => /^(tallas?|sizes?)(\s|$)/i.test(title);
/** «S / Blanco»: the size first, as in a new product, whatever the order of its options. */
export const variantTitle = (options: Record<string, string>) =>
  Object.entries(options)
    .sort(([a], [b]) => Number(isSizeAxis(b)) - Number(isSizeAxis(a)))
    .map(([, value]) => value)
    .join(" / ");

/** One row per available size. Keep the product's axis order even when size is picked last. */
export function selectedSizeVariants(
  axes: VariantAxis[],
  size: VariantAxis,
  available: string[],
  selected: Record<string, string>,
  sizes: string[],
  skus: Record<string, string>,
  sizeListId?: string,
) {
  return available
    .filter((value) => sizes.includes(value))
    .map((value) => {
      const options = Object.fromEntries(
        axes.map((axis) => [axis.title, axis.title === size.title ? value : selected[axis.title]]),
      );
      const sku = skus[value]?.trim();
      return {
        title: variantTitle(options),
        options,
        ...(sizeListId ? { sizeListId } : {}),
        ...(sku ? { sku } : {}),
      };
    });
}
