import { MedusaError } from "@medusajs/framework/utils";

/**
 * A product the administration took off sale (AG-254). While its metadata has the mark, the store
 * can edit it but not publish it again: only the administration lifts it.
 */
export const WITHDRAWN_KEY = "agestyles_withdrawn";
export type Withdrawal = { reason: string; at: string; by: string; was: string };

type Metadata = Record<string, unknown> | null | undefined;

export function readWithdrawal(metadata: Metadata): Withdrawal | null {
  const mark = metadata?.[WITHDRAWN_KEY] as Withdrawal | undefined | "";
  return mark && typeof mark === "object" && typeof mark.reason === "string" ? mark : null;
}

/** Called before a store publishes one of its products. */
export function assertNotWithdrawn(metadata: Metadata) {
  const mark = readWithdrawal(metadata);
  if (mark)
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `La administración de AgeStyles retiró este producto de la venta: ${mark.reason}. Escríbele cuando esté corregido para volver a publicarlo.`,
    );
}
