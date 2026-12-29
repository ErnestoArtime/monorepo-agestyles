import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { isMarketplaceAdmin, runsStore } from "./product-ownership";

/** The selected store and its member, when they run it or administer the whole marketplace. */
export async function managedStore(req: AuthenticatedMedusaRequest) {
  const sellerId = (req as { seller_context?: { seller_id?: string } }).seller_context?.seller_id;
  const memberId = req.auth_context?.actor_id;
  if (!sellerId || !memberId || req.auth_context?.actor_type !== "member")
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (
    !(await runsStore(req.scope, sellerId, memberId)) &&
    !(await isMarketplaceAdmin(req.scope, memberId))
  )
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda puede ver o cambiar esto.",
    );
  return { sellerId, memberId };
}
