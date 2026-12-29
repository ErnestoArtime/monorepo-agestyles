import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import { orderAsAdministrator } from "../../../../../../lib/admin-orders";
import { COLLECTION_METHODS, collectOrder } from "../../../../../../lib/store-collection";

const bodySchema = z.object({
  method: z.enum(COLLECTION_METHODS),
  note: z.string().trim().max(200).optional(),
});

/** Records that the store was paid, when it cannot do it itself. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { actorId, orderId, sellerId } = await orderAsAdministrator(req);
  const body = bodySchema.safeParse(req.body ?? {});
  if (!body.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige cómo se pagó.");
  const { payment, changed } = await collectOrder(req.scope, {
    orderId,
    sellerId,
    memberId: actorId,
    ...body.data,
  });
  res.json({ order_id: orderId, status: payment.status, changed });
}
