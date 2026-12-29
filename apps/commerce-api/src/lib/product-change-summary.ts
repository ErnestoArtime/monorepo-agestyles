export type StagedAction = { action?: string | null; details?: Record<string, unknown> | null };
export type ChangeLine = {
  label: string;
  before?: string | null;
  after?: string | null;
  /** Photo URLs, for the changes that are seen and not read. */
  photos_before?: string[];
  photos_after?: string[];
};

const FIELD: Record<string, string> = {
  title: "Nombre",
  description: "Descripción",
  thumbnail: "Foto principal",
  images: "Fotos",
  status: "Estado",
  categories: "Categoría",
  options: "Talla o color",
  sku: "SKU",
  handle: "Dirección",
};
const text = (value: unknown): string | null =>
  value === null || value === undefined || value === ""
    ? null
    : typeof value === "object"
      ? JSON.stringify(value).slice(0, 200)
      : String(value)
          .replace(/<[^>]+>/g, " ")
          .trim()
          .slice(0, 600);
const optionValues = (value: unknown) => Object.values((value as object | null) ?? {}).join(" / ");
const photos = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value])
    .map((photo) => (typeof photo === "string" ? photo : (photo as { url?: string } | null)?.url))
    .filter((url): url is string => typeof url === "string" && /^https?:/.test(url))
    .slice(0, 12);

/**
 * What a store asks to change, in the words of the product sheet. The administration approved
 * these requests seeing only their date (AG-201). An action it does not know is still listed.
 */
export function changeSummary(
  actions: StagedAction[],
  variantTitles: ReadonlyMap<string, string>,
): ChangeLine[] {
  return actions.flatMap<ChangeLine>(({ action, details: raw }) => {
    const details = raw ?? {};
    const variant = variantTitles.get(String(details.variant_id ?? "")) ?? "variante";
    if (action === "UPDATE") {
      const field = String(details.field ?? "");
      // The rest only follows from the category, which is listed.
      if (field === "metadata")
        return "agestyles_color_photos" in ((details.value as object | null) ?? {})
          ? [{ label: "Color de cada foto", after: "Cambia" }]
          : [];
      if (field === "categories")
        return [{ label: FIELD[field], before: text(details.before), after: text(details.after) }];
      if (field === "images" || field === "thumbnail")
        return [
          {
            label: FIELD[field],
            photos_before: photos(details.previous_value),
            photos_after: photos(details.value),
          },
        ];
      return [
        {
          label: FIELD[field] ?? (field || "Datos"),
          before: text(details.previous_value),
          after: text(details.value),
        },
      ];
    }
    if (action === "VARIANT_UPDATE") {
      const fields = (details.fields ?? {}) as Record<string, unknown>;
      const previous = (details.previous_fields ?? {}) as Record<string, unknown>;
      return Object.entries(fields).map(([field, value]) => ({
        label: `${FIELD[field] ?? field} de «${variant}»`,
        before: text(field === "options" ? optionValues(previous[field]) : previous[field]),
        after: text(field === "options" ? optionValues(value) : value),
      }));
    }
    if (action === "VARIANT_ADD") {
      const added = (details.variant ?? {}) as { title?: string; sku?: string };
      return [
        {
          label: "Variante nueva",
          after: [added.title, added.sku].filter(Boolean).join(" · ") || null,
        },
      ];
    }
    // The whole sheet is shown instead of a line about it.
    if (action === "PRODUCT_ADD") return [];
    if (action === "VARIANT_REMOVE") return [{ label: "Se retira la variante", before: variant }];
    return [{ label: "Otro cambio", after: text(action) }];
  });
}
