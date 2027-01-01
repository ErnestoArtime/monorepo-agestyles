const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
const defaultLabel = /^(?:default(?: variant)?|__default__|única|variante única)$/i;
const numericSize = /^\d+(?:[.,]\d+)?$/;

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
    return a.localeCompare(b, "es", { numeric: true });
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
