import type { MedusaResponse } from "@medusajs/framework/http";
import {
  catalogManager,
  catalogRequests,
  changeOwnRequest,
  sendFile,
} from "../../../../../../../lib/catalog-requests";
import type { CommissionRequest } from "../../../../../../../lib/vendor-commissions";

/** The store downloads a file of its own request. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId } = await catalogManager(req);
  const service = catalogRequests(req.scope);
  const request = await service.find(req.params.id, sellerId);
  sendFile(res, await service.readFile(request.id, req.params.file_id));
}

/** Takes a file out before sending the request. */
export async function DELETE(req: CommissionRequest, res: MedusaResponse) {
  await changeOwnRequest(req, (service, request) =>
    service.removeDraftFile(request, req.params.file_id),
  );
  res.json({ deleted: true });
}
