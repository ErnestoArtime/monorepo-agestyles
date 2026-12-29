/** Codificadores (AG-243): what can be renamed or deleted in sizes, brands and families. */

export type UsageRow = { value_id: string; product_id: string };

/** Products that use a list, in total and per value. */
export function usageSummary(rows: UsageRow[]) {
  const values: Record<string, number> = {};
  const seen = new Set<string>();
  for (const { value_id, product_id } of rows) {
    const key = `${value_id} ${product_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    values[value_id] = (values[value_id] ?? 0) + 1;
  }
  return { products: new Set(rows.map((row) => row.product_id)).size, values };
}

const usedBy = (count: number) => (count === 1 ? "usa 1 producto" : `usan ${count} productos`);

export const inUseMessage = (count: number, article: "la" | "lo", action = "eliminar") =>
  `${article === "la" ? "La" : "Lo"} ${usedBy(count)}: no se puede ${action}. Puedes dejar de ${
    article === "la" ? "ofrecerla" : "ofrecerlo"
  }.`;

export const cleanName = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").normalize("NFC") : "";

export const sameName = (a: string, b: string) =>
  cleanName(a).toLowerCase() === cleanName(b).toLowerCase();

/**
 * Tienda finds the sizes of a product by the name of their list («Talla…»), and a bare «Talla» is
 * the list of the imported products: a new name has to keep that shape. Returns what is wrong.
 */
export function sizeTypeNameProblem(name: string) {
  if (name.length > 60) return "El nombre es demasiado largo: 60 letras como máximo.";
  return /^talla\s+\S/i.test(name)
    ? null
    : "Escribe «Talla» y de qué es, por ejemplo «Talla de anillo». Así la Tienda la reconoce en sus filtros.";
}

export function sizeNameProblem(name: string) {
  if (!name) return "Escribe el nombre de la talla.";
  return name.length > 30 ? "El nombre es demasiado largo: 30 letras como máximo." : null;
}

/** The new order has to name everything in the list, once: another person may have changed it. */
export const sameMembers = (ids: string[], current: string[]) =>
  ids.length === current.length &&
  new Set(ids).size === ids.length &&
  ids.every((id) => current.includes(id));
