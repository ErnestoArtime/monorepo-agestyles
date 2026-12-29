import { lineOfferId } from "./line-discount";

type Line = {
  id: string;
  quantity: number;
  title?: string | null;
  product_title?: string | null;
  metadata?: Record<string, unknown> | null;
};
export type OfferNow = {
  seller_id: string;
  seller?: { id: string; name: string } | null;
  in_stock?: boolean;
  inventory_quantity?: number | null;
};
export type LineProblem = { left: number; note: string };

/**
 * The lines that cannot be bought as they are (AG-255). `offers` is what the shop sells now; null
 * while it has not answered, and then nothing is said.
 */
export function cartProblems(
  lines: readonly Line[],
  offers: ReadonlyMap<string, OfferNow> | null,
): Map<string, LineProblem> {
  const problems = new Map<string, LineProblem>();
  if (!offers) return problems;
  const wanted = new Map<string, number>();
  for (const line of lines) {
    const id = lineOfferId(line);
    if (id) wanted.set(id, (wanted.get(id) ?? 0) + line.quantity);
  }
  for (const line of lines) {
    const id = lineOfferId(line);
    if (!id) continue;
    const offer = offers.get(id);
    const left = offer?.inventory_quantity;
    if (!offer) problems.set(line.id, { left: 0, note: "Ya no está a la venta" });
    else if (offer.in_stock === false) problems.set(line.id, { left: 0, note: "Agotado" });
    else if (typeof left === "number" && left > 0 && left < (wanted.get(id) ?? 0))
      problems.set(line.id, {
        left,
        note: left === 1 ? "Solo queda 1 unidad" : `Solo quedan ${left} unidades`,
      });
  }
  return problems;
}

/** Names the products that stop the purchase; null when none does. */
export function problemMessage(lines: readonly Line[], problems: Map<string, LineProblem>) {
  const found = lines.flatMap((line) => {
    const problem = problems.get(line.id);
    return problem ? [{ name: line.product_title || line.title || "Un producto", problem }] : [];
  });
  if (!found.length) return null;
  const [{ name, problem }] = found;
  if (found.length > 1)
    return `Hay ${found.length} productos sin existencias suficientes: ${found
      .map((entry) => `«${entry.name}»`)
      .join(", ")}.`;
  return `«${name}»: ${problem.note.toLowerCase()}. ${problem.left ? "Baja la cantidad para seguir." : "Quítalo para seguir."}`;
}

/** The cart by store, in the order they were added; one group without name while it is unknown. */
export function linesByStore<T extends Line>(
  lines: readonly T[],
  offers: ReadonlyMap<string, OfferNow> | null,
): { store: { id: string; name: string } | null; lines: T[] }[] {
  const groups = new Map<string, { store: { id: string; name: string } | null; lines: T[] }>();
  for (const line of lines) {
    const seller = offers?.get(lineOfferId(line) ?? "")?.seller;
    const key = seller?.id ?? "";
    const group = groups.get(key) ?? {
      store: seller ? { id: seller.id, name: seller.name } : null,
      lines: [],
    };
    group.lines.push(line);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Number(!a.store) - Number(!b.store));
}
