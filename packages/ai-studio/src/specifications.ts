/**
 * «Sugerir características» (AG-127): the AI proposes values for the fields of the product's
 * catalog family from what the seller wrote. Every value is checked here against the frozen
 * field (allowed options, numeric bounds, yes/no) and dropped when it does not fit; the app
 * shows the rest as suggestions the seller confirms before creating or saving the product.
 */

/** The parts of a catalog field this needs (see `@agestyles/domain/catalog-pim`). */
export type SuggestibleField = {
  key: string;
  type: "text" | "number" | "boolean" | "select" | "multiselect";
  options: string[];
  unit_symbol?: string;
  minimum?: number;
  maximum?: number;
  help?: string;
};

export type SpecificationContext = {
  title: string;
  description?: string;
  brand?: string;
  category?: string;
};

const lower = (value: string) => value.trim().toLocaleLowerCase("es");

export function buildSpecificationPrompt(
  fields: SuggestibleField[],
  product: SpecificationContext,
): string {
  const lines = fields.map((field) => {
    const unit = field.unit_symbol ? ` en ${field.unit_symbol}` : "";
    const kind =
      field.type === "select"
        ? `una de: ${field.options.join(" | ")}`
        : field.type === "multiselect"
          ? `una o varias de: ${field.options.join(" | ")}, separadas por coma`
          : field.type === "boolean"
            ? "Sí o No"
            : field.type === "number"
              ? `un número${unit}, sin unidad`
              : "texto breve";
    return `- "${field.key}": ${kind}${field.help ? ` (${field.help})` : ""}`;
  });
  return [
    "Eres asistente de catálogo de una tienda en Cuba. Rellena características de un producto.",
    "Usa SOLO lo que diga el texto del producto o sea evidente por el tipo de producto.",
    "Si un dato no consta, no lo incluyas. No inventes medidas, potencias ni materiales.",
    'Responde solo con un objeto JSON, por ejemplo {"Material":"Cuero"}.',
    "",
    "Características posibles:",
    ...lines,
    "",
    `Producto: ${product.title}`,
    product.brand ? `Marca: ${product.brand}` : "",
    product.category ? `Categoría: ${product.category}` : "",
    product.description ? `Descripción: ${product.description.slice(0, 1500)}` : "",
  ]
    .filter((line, index, all) => line || all[index - 1])
    .join("\n");
}

function jsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function fit(field: SuggestibleField, raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = (Array.isArray(raw) ? raw.join(",") : String(raw)).trim();
  if (!text) return null;
  switch (field.type) {
    case "select":
      return field.options.find((option) => lower(option) === lower(text)) ?? null;
    case "multiselect": {
      const chosen = text
        .split(",")
        .map((part) => field.options.find((option) => lower(option) === lower(part)))
        .filter((option): option is string => Boolean(option));
      return chosen.length ? [...new Set(chosen)].join(", ") : null;
    }
    case "boolean":
      if (["sí", "si", "true", "yes"].includes(lower(text))) return "Sí";
      if (["no", "false"].includes(lower(text))) return "No";
      return null;
    case "number": {
      // «1.200 W» is a thousand in Spanish; «1,5 kg» is one and a half.
      const digits = text.replace(/[^\d.,+-]/g, "");
      const normalized = /^\d{1,3}(\.\d{3})+$/.test(digits)
        ? digits.replace(/\./g, "")
        : digits.replace(",", ".");
      const number = Number(normalized);
      if (!Number.isFinite(number) || !/\d/.test(text)) return null;
      if (typeof field.minimum === "number" && number < field.minimum) return null;
      if (typeof field.maximum === "number" && number > field.maximum) return null;
      return String(number);
    }
    case "text":
      return text.length <= 200 ? text : null;
    default:
      return null;
  }
}

/** Keeps only known fields whose suggested value fits the field; keys use the field's spelling. */
export function parseSpecificationSuggestions(
  text: string,
  fields: SuggestibleField[],
): Record<string, string> {
  const object = jsonObject(text);
  if (!object) return {};
  const byKey = new Map(fields.map((field) => [lower(field.key), field]));
  const suggestions: Record<string, string> = {};
  for (const [key, raw] of Object.entries(object)) {
    const field = byKey.get(lower(key));
    if (!field) continue;
    const value = fit(field, raw);
    if (value !== null) suggestions[field.key] = value;
  }
  return suggestions;
}
