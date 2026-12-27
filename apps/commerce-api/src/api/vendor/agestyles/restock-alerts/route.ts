import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { demandResponse, setWatchedResponse } from "../../../../lib/restock-alerts";
import { sellableVariants } from "../../../../lib/storefront-catalog";

type StoreRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};

function sellerFor(req: StoreRequest, rights: string[]): string {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || !rights.includes(req.permissions?.products ?? "")) {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Tu rol no permite gestionar los productos agotados.",
    );
  }
  return sellerId;
}

/** «Agotados y avisos» of the selected store (AG-184): its sold-out products and their demand. */
export async function GET(req: StoreRequest, res: MedusaResponse) {
  const sellerId = sellerFor(req, ["view", "edit", "manage"]);
  res.json(await demandResponse(req.scope, sellerId, await sellableVariants(req.scope, sellerId)));
}

/** Keeps one of the store's products on show when it is sold out, or hides it again. */
export async function POST(req: StoreRequest, res: MedusaResponse) {
  const sellerId = sellerFor(req, ["edit", "manage"]);
  res.json(await setWatchedResponse(req.scope, sellerId, req.auth_context.actor_id, req.body));
}
