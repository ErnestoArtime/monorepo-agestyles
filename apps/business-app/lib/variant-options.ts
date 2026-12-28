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
