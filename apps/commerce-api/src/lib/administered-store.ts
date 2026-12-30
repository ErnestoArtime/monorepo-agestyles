import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { requireAdministrator } from "./codifiers";
import { isSellerId } from "./store-info";

/** The store of an administration route, once it is an administrator who asks (AG-253). */
export function administeredStore(req: AuthenticatedMedusaRequest) {
  requireAdministrator(req);
  if (!isSellerId(req.params.id))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Esa tienda no existe.");
  return req.params.id;
}
