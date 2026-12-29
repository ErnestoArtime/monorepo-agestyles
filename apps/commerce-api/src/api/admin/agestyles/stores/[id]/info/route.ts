import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { isSellerId, readSellerInfo, writeEditedInfo } from "../../../../../../lib/store-info";

function sellerIdOf(req: AuthenticatedMedusaRequest): string {
  if (!isSellerId(req.params.id))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
  return req.params.id;
}

/** Marketplace administration: the information of any store (Medusa protects /admin). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ info: await readSellerInfo(req.scope, sellerIdOf(req)) });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellerId = sellerIdOf(req);
  res.json({ info: await writeEditedInfo(req.scope, sellerId, req.body) });
}
