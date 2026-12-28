import type { MedusaResponse } from "@medusajs/framework/http";
import {
  catalogManager,
  catalogRequests,
  changeOwnRequest,
  readUpload,
} from "../../../../../../lib/catalog-requests";
import type { CommissionRequest } from "../../../../../../lib/vendor-commissions";

/** One file per call, as raw bytes with its name in `?name=`. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  // Before reading 10 MB from someone who may not send them.
  const { sellerId } = await catalogManager(req);
  await catalogRequests(req.scope).find(req.params.id, sellerId);
  const bytes = await readUpload(req);
  const { id, name, mime, size } = await changeOwnRequest(req, (service, request) =>
    service.addFile(request, req.query.name, bytes),
  );
  res.status(201).json({ file: { id, name, mime, size } });
}
