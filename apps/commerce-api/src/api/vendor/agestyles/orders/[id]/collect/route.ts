import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import { COLLECTION_METHODS, collectOrder } from "../../../../../../lib/store-collection";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

const bodySchema = z.object({
  method: z.enum(COLLECTION_METHODS),
  note: z.string().trim().max(200).optional(),
});

/** The store says it was paid for an order (AG-208). Who may prepare it may also collect it. */
export async function POST(req: SellerRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  const memberId = req.auth_context?.actor_id;
  if (!sellerId || !memberId)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (
    req.permissions_enforced !== true ||
    !["edit", "manage"].includes(req.permissions?.orders ?? "")
  )
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite registrar cobros.");
  const body = bodySchema.safeParse(req.body ?? {});
  if (!body.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige cómo te pagaron.");
  const { payment, changed } = await collectOrder(req.scope, {
    orderId: req.params.id,
    sellerId,
    memberId,
    ...body.data,
  });
  res.json({ order_id: req.params.id, status: payment.status, changed });
}
