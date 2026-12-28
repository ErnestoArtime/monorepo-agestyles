import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { readDocument } from "../../../../../../../../lib/catalog-reader";
import { catalogRequests } from "../../../../../../../../lib/catalog-requests";

/** Reads one file of an open request with AI. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = catalogRequests(req.scope);
  const request = await service.find(req.params.id);
  if (request.status === "draft")
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la solicitud.");
  const { bytes } = await service.readFile(request.id, req.params.file_id);
  res.json(await readDocument(req, bytes));
}
