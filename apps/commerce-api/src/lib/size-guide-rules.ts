/** «Guía de tallas» of a store (AG-256): a text, a photo or both for each type of size. Pure rules. */
export type SizeGuide = {
  /** The option it explains, such as «Talla de calzado»; null for the sizes without their own. */
  size_type: string | null;
  text: string | null;
  photo: string | null;
};
export const MAX_SIZE_GUIDES = 12;
export const MAX_GUIDE_TEXT = 2000;

export class SizeGuideError extends Error {}

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

export function parseSizeGuides(body: unknown): SizeGuide[] {
  const raw = (body as { guides?: unknown } | null)?.guides;
  if (!Array.isArray(raw)) throw new SizeGuideError("Faltan las guías de tallas.");
  if (raw.length > MAX_SIZE_GUIDES)
    throw new SizeGuideError(`Puedes tener como máximo ${MAX_SIZE_GUIDES} guías.`);
  const seen = new Set<string>();
  return raw.map((entry) => {
    const guide = (entry ?? {}) as Record<string, unknown>;
    const type =
      typeof guide.size_type === "string" ? guide.size_type.trim().replace(/\s+/g, " ") : "";
    if (type.length > 60) throw new SizeGuideError("El tipo de talla es demasiado largo.");
    const name = type ? `«${type}»` : "de todas las tallas";
    if (seen.has(fold(type))) throw new SizeGuideError(`La guía ${name} está repetida.`);
    seen.add(fold(type));
    // Its lines are kept: a table of sizes is one size per line.
    const text = typeof guide.text === "string" ? guide.text.replace(/\r\n?/g, "\n").trim() : "";
    if (text.length > MAX_GUIDE_TEXT)
      throw new SizeGuideError(`La guía ${name} admite como máximo ${MAX_GUIDE_TEXT} caracteres.`);
    const photo = typeof guide.photo === "string" ? guide.photo.trim() : "";
    if (photo && (!/^https:\/\/\S+$/.test(photo) || photo.length > 500))
      throw new SizeGuideError(`La foto de la guía ${name} no es válida.`);
    if (!text && !photo) throw new SizeGuideError(`Escribe la guía ${name} o añade una foto.`);
    return { size_type: type || null, text: text || null, photo: photo || null };
  });
}

/** What is stored, or none if it is not what this file writes. */
export function readSizeGuides(stored: unknown): SizeGuide[] {
  try {
    return parseSizeGuides({ guides: stored });
  } catch {
    return [];
  }
}

/** «Medidas» of a single piece: a characteristic of its family, as the store wrote it. */
export function productMeasures(metadata: Record<string, unknown> | null | undefined) {
  const specifications = metadata?.catalog_specifications;
  if (!specifications || typeof specifications !== "object") return null;
  const value = Object.entries(specifications).find(([name]) => fold(name) === "medidas")?.[1];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
