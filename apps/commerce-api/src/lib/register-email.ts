import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";

/**
 * Medusa registers any text as the address of a new access (AG-304): a mistyped one left a login
 * that nobody can use or recover.
 */
export const isEmail = (value: unknown) =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export function registerEmailGate(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  next(
    isEmail(email)
      ? undefined
      : new MedusaError(MedusaError.Types.INVALID_DATA, "Escribe un correo válido."),
  );
}
