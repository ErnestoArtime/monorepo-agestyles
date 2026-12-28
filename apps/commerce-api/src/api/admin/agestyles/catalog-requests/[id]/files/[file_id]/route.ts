import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { catalogRequests, sendFile } from "../../../../../../../lib/catalog-requests";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = catalogRequests(req.scope);
  const request = await service.find(req.params.id);
  if (request.status === "draft")
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la solicitud.");
  sendFile(res, await service.readFile(request.id, req.params.file_id));
}
