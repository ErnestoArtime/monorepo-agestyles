import { MedusaError } from "@medusajs/framework/utils";

export const MAX_REASON = 240;

/** A reason written by a person, without invisible characters; null when there is none. */
export function parseReason(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const reason =
    typeof value === "string" ? value.replace(/[\u200B-\u200F\u2060\uFEFF]/g, "").trim() : "";
  if (!reason && typeof value === "string") return null;
  if (reason.length < 3 || reason.length > MAX_REASON)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `El motivo debe tener entre 3 y ${MAX_REASON} caracteres.`,
    );
  return reason;
}
