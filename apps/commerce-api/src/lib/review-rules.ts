import { MedusaError } from "@medusajs/framework/utils";

/** Pure rules of the reviews (AG-224): who signs, what can be written and until when. */
export const EDIT_DAYS = 30;
export const MAX_COMMENT = 1000;
export const ANONYMOUS = "Comprador";

export type ReviewInput = {
  order_id: string;
  reference: "product" | "seller";
  reference_id: string;
  rating: number;
  comment: string | null;
  anonymous: boolean;
};

function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
}

/**
 * «Marta P.»: one word of the first name, because some people write the whole name there, and the
 * initial of the last one. Anything that is not a name (an email, a phone) is never published.
 */
export function publicName(
  first: string | null | undefined,
  last: string | null | undefined,
  anonymous?: boolean | null,
): string {
  const name = (first ?? "").trim().split(/\s+/)[0]!;
  if (anonymous || !/^\p{L}[\p{L}'’-]{0,29}$/u.test(name)) return ANONYMOUS;
  const initial = /^\p{L}/u.exec((last ?? "").trim())?.[0];
  return (
    name.charAt(0).toLocaleUpperCase("es") +
    name.slice(1) +
    (initial ? ` ${initial.toLocaleUpperCase("es")}.` : "")
  );
}

/** Text written by a person: no blank lines in a row, and a length the screens can show. */
export function parseText(
  value: unknown,
  { min, max, missing }: { min: number; max: number; missing: string },
): string {
  const text = typeof value === "string" ? value.trim().replace(/\n{3,}/g, "\n\n") : "";
  if (text.length < min) invalid(missing);
  if (text.length > max) invalid(`El texto puede tener como máximo ${max} caracteres.`);
  return text;
}

export function parseReview(body: unknown): ReviewInput {
  const raw = (body ?? {}) as Record<string, unknown>;
  const { order_id: orderId, reference, reference_id: referenceId, rating } = raw;
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9_]+$/.test(orderId))
    invalid("Pedido no válido.");
  if (
    (reference !== "product" && reference !== "seller") ||
    typeof referenceId !== "string" ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(referenceId)
  )
    invalid("Elige sobre qué quieres opinar.");
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5)
    invalid("Elige una nota de 1 a 5.");
  if (raw.comment != null && typeof raw.comment !== "string") invalid("Comentario no válido.");
  if (raw.anonymous !== undefined && typeof raw.anonymous !== "boolean")
    invalid("Indica si quieres salir con tu nombre.");
  return {
    order_id: orderId,
    reference,
    reference_id: referenceId,
    rating,
    comment: parseText(raw.comment ?? "", { min: 0, max: MAX_COMMENT, missing: "" }) || null,
    anonymous: raw.anonymous === true,
  };
}

export const editableUntil = (createdAt: string | Date) =>
  new Date(new Date(createdAt).getTime() + EDIT_DAYS * 86_400_000);

type Moments = {
  reported_at?: string | Date | null;
  moderated_at?: string | Date | null;
  edited_at?: string | Date | null;
};
const at = (value?: string | Date | null) => (value ? new Date(value).getTime() : 0);

/** The administration has not decided on the store's report yet. */
export const openReport = (row: Moments) =>
  at(row.reported_at) > 0 && at(row.moderated_at) < at(row.reported_at);

/** Once per review, and again only if the buyer changed it after the administration's decision. */
export const canReport = (row: Moments) =>
  !at(row.reported_at) || (!openReport(row) && at(row.edited_at) > at(row.moderated_at));

export function parsePage(query: Record<string, unknown>) {
  const whole = (value: unknown, fallback: number) =>
    typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : fallback;
  return {
    limit: Math.min(50, Math.max(1, whole(query.limit, 10))),
    offset: whole(query.offset, 0),
  };
}
