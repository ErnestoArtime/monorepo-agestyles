import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { switchDeliveryOptions } from "../../../../../lib/delivery";

/** Applies the delivery rules to every store's home delivery option, or restores fixed prices. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const action = (req.body as { action?: unknown } | undefined)?.action;
  if (action !== "apply" && action !== "restore") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Acción no válida.");
  }
  res.json({ options: await switchDeliveryOptions(req.scope, action) });
}
