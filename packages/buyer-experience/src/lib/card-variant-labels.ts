const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL"];
const defaultLabel = /^(?:default(?: variant)?|__default__|única|variante única)$/i;
const numericSize = /^\d+(?:[.,]\d+)?$/;

/** Families of measures that can be told apart in size: «250 g» goes before «1 kg». */
const units: Record<string, [family: string, factor: number]> = {
  g: ["weight", 1],
  kg: ["weight", 1000],
  lb: ["weight", 453.6],
  ml: ["volume", 1],
  cl: ["volume", 10],
  l: ["volume", 1000],
  mm: ["length", 1],
  cm: ["length", 10],
  m: ["length", 1000],
  gb: ["data", 1],
  tb: ["data", 1024],
};

function measure(value: string): { family: string; amount: number } | null {
  const size = sizes.indexOf(value.toUpperCase());
  if (size !== -1) return { family: "size", amount: size };
  // «36-37» and «36/37» are ordered by their first number.
  const match = /^(\d+(?:[.,]\d+)?)(?:\s*[-/]\s*\d+(?:[.,]\d+)?)?\s*([a-z]*)$/i.exec(value);
  if (!match) return null;
  const unit = match[2] ? units[match[2].toLowerCase()] : (["number", 1] as const);
  return unit ? { family: unit[0], amount: Number(match[1]!.replace(",", ".")) * unit[1] } : null;
}

/** Sizes and measures from small to large; any other option keeps the order the store gave it. */
export function inSizeOrder<T>(values: T[], label: (value: T) => string): T[] {
  const measured = values.map((value) => ({ value, found: measure(label(value).trim()) }));
  const family = measured[0]?.found?.family;
  if (!family || measured.some(({ found }) => found?.family !== family)) return values;
  return measured.sort((a, b) => a.found!.amount - b.found!.amount).map(({ value }) => value);
}

let labelCollator: Intl.Collator | undefined;

function cleanLabels(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const labels = new Map<string, string>();
  for (const value of input) {
    if (typeof value !== "string") continue;
    const label = value.trim();
    if (label && !defaultLabel.test(label)) labels.set(label.toLocaleLowerCase("es"), label);
  }
  return [...labels.values()].sort((a, b) => {
    const ai = sizes.indexOf(a.toUpperCase());
    const bi = sizes.indexOf(b.toUpperCase());
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    if (numericSize.test(a) && numericSize.test(b))
      return Number(a.replace(",", ".")) - Number(b.replace(",", "."));
    return (labelCollator ??= new Intl.Collator("es", { numeric: true })).compare(a, b);
  });
}

/** The list has limited space; keep concrete options and say how many more exist. */
export function cardVariantSummary(input: unknown): string | null {
  const labels = cleanLabels(input);
  if (!labels.length) return null;
  const allSizes = labels.every(
    (label) => sizes.includes(label.toUpperCase()) || numericSize.test(label),
  );
  const shown: string[] = [];
  for (const label of labels) {
    const limit = allSizes ? 8 : 4;
    const budget = allSizes ? 48 : 32;
    if (shown.length >= limit || (shown.length && [...shown, label].join(" · ").length > budget))
      break;
    shown.push(label);
  }
  const remaining = labels.length - shown.length;
  return `${allSizes ? "Tallas" : "Disponibles"}: ${shown.join(" · ")}${remaining ? ` +${remaining}` : ""}`;
}

/** Favorites use a bulk regional offer query rather than the paginated catalog.
 * Never infer that a variant is available from its title or absent stock information.
 */
export function confirmedVariantLabels(
  variants: { id: string; title?: string | null }[] | null | undefined,
  offers: {
    variant_id: string;
    in_stock?: boolean;
    calculated_price?: { calculated_amount: number; currency_code: string } | null;
  }[],
): string[] {
  const confirmed = new Set(
    offers
      .filter(
        ({ in_stock, calculated_price }) =>
          in_stock === true &&
          !!calculated_price &&
          Number.isFinite(calculated_price.calculated_amount) &&
          calculated_price.calculated_amount >= 0 &&
          !!calculated_price.currency_code,
      )
      .map(({ variant_id }) => variant_id),
  );
  return cleanLabels(
    (variants ?? []).filter(({ id }) => confirmed.has(id)).map(({ title }) => title),
  );
}
