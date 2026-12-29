export const MAX_DELIVERY_NOTE = 300;

/**
 * `metadata.delivery_note` of a cart (AG-255): what the buyer tells the store or whoever delivers.
 * Mercur copies the cart's metadata to each store's order. Null when there is nothing wrong.
 */
export function deliveryNoteProblem(body: unknown): string | null {
  const metadata = (body as { metadata?: Record<string, unknown> | null } | null)?.metadata;
  const note = metadata?.delivery_note;
  if (note === undefined || note === null) return null;
  if (typeof note !== "string") return "La nota de entrega debe ser un texto.";
  return note.length > MAX_DELIVERY_NOTE
    ? `La nota de entrega admite hasta ${MAX_DELIVERY_NOTE} caracteres.`
    : null;
}
