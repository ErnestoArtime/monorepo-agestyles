import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";

export type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

/** The selected store, if its member may see (or answer) reviews: Mercur's `reviews` permission. */
export function reviewsSeller(req: SellerRequest, right: "view" | "edit" = "view") {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Elige una tienda.");
  const granted = req.permissions_enforced === true ? req.permissions?.reviews : undefined;
  const canEdit = granted === "edit" || granted === "manage";
  if (!canEdit && (right === "edit" || granted !== "view"))
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      right === "edit"
        ? "Tu cuenta no puede responder ni denunciar opiniones."
        : "Tu cuenta no puede ver las opiniones.",
    );
  return { sellerId, canEdit };
}
