import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { isMarketplaceAdmin, runsStore } from "./product-ownership";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

const LEVELS = ["view", "edit", "manage"];

/** The signed-in member, in the selected store, with at least that right over its orders. */
export function orderActor(req: AuthenticatedMedusaRequest, level: "view" | "edit" | "manage") {
  const {
    seller_context: context,
    permissions,
    permissions_enforced: enforced,
  } = req as SellerRequest;
  const sellerId = context?.seller_id;
  const memberId = req.auth_context?.actor_id;
  if (!sellerId || !memberId)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (enforced !== true || LEVELS.indexOf(permissions?.orders ?? "none") < LEVELS.indexOf(level))
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      level === "view"
        ? "Tu rol no permite consultar pedidos."
        : "Tu rol no permite cambiar pedidos.",
    );
  return { sellerId, memberId };
}

/** The owner, the store's «Administración» or the administration of the marketplace. */
export async function requireOrderManager(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  action: string,
) {
  if (!(await runsStore(scope, sellerId, memberId)) && !(await isMarketplaceAdmin(scope, memberId)))
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      `Solo quien lleva la tienda puede ${action}.`,
    );
}
