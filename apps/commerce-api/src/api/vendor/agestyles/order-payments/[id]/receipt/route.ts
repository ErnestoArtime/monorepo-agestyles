import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { orderActor } from "../../../../../../lib/order-actor";
import { storePayment } from "../../../../../../lib/order-payment-review";

/** The photo of a proof of the store's own orders (AG-251); it is never cached. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = orderActor(req, "view");
  const { service, payment } = await storePayment(req.scope, sellerId, req.params.id);
  const receipt = await service.retrieveReceiptImage(payment.id);
  if (!receipt)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "El comprobante no tiene una imagen.");
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ image_base64: receipt });
}
