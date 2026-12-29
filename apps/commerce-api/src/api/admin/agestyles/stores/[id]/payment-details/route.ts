import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { sellerName } from "../../../../../../lib/notifications";
import { isSellerId } from "../../../../../../lib/store-info";
import { readStorePayment, writeStorePayment } from "../../../../../../lib/store-payment";

async function store(req: AuthenticatedMedusaRequest) {
  const { id } = req.params;
  if (!isSellerId(id) || !(await sellerName(req.scope, id)))
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  return id;
}

/** Marketplace administration: how any store gets paid (AG-257). Its owner is told of a change. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await readStorePayment(req.scope, await store(req)));
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const author = { type: "user" as const, id: req.auth_context.actor_id };
  res.json(await writeStorePayment(req.scope, await store(req), author, req.body));
}
