import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { isSellerId } from "../../../../../../lib/store-info";
import { deleteStore, storeRemovalCheck } from "../../../../../../lib/store-removal";

function sellerId(req: AuthenticatedMedusaRequest) {
  const id = req.params.id;
  if (!isSellerId(id)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
  return id;
}

/** Whether the store can be deleted (no orders), for the confirmation (Medusa protects /admin). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await storeRemovalCheck(req.scope, sellerId(req)));
}

/** Deletes a store without orders: `{ confirm_name }` must be its exact name. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await deleteStore(req.scope, sellerId(req), req.body));
}
