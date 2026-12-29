import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { cancelOrder } from "../../../../../../lib/order-cancel";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

export async function POST(req: SellerRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || req.permissions?.orders !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cancelar pedidos.");
  }

  const orderId = req.params.id;
  const changed = await cancelOrder(req.scope, orderId, {
    id: sellerId,
    sellerId,
    reason: (req.body as { reason?: string } | undefined)?.reason,
  });
  res.json({ order_id: orderId, status: "canceled", changed });
}
