import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!req.auth_context?.actor_id || req.auth_context.actor_type !== "user") {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Se requiere una cuenta de administración.",
    );
  }

  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  const receipt = await service.retrieveReceiptImage(req.params.id);
  if (!receipt) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "El comprobante no tiene una imagen.");
  }

  res.setHeader("Cache-Control", "private, no-store");
  res.json({ image_base64: receipt });
}
