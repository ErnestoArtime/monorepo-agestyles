import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import { requireOwnOrder, suspendedStore } from "../../../../../../lib/closing-orders";
import { COLLECTION_METHODS, collectOrder } from "../../../../../../lib/store-collection";

export const AUTHENTICATE = false;

const bodySchema = z.object({ method: z.enum(COLLECTION_METHODS) });

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, memberId } = await suspendedStore(req, "edit");
  const orderId = req.params.id;
  await requireOwnOrder(req.scope, sellerId, orderId);
  const body = bodySchema.safeParse(req.body ?? {});
  if (!body.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige cómo te pagaron.");
  const { payment, changed } = await collectOrder(req.scope, {
    orderId,
    sellerId,
    memberId,
    ...body.data,
  });
  res.json({ order_id: orderId, status: payment.status, changed });
}
