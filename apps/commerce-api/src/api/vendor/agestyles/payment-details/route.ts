import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { managedStore } from "../../../../lib/store-manager";
import { readStorePayment, writeStorePayment } from "../../../../lib/store-payment";

/** «Cómo te pagan» of the selected store (AG-257): only who runs it, also to read it. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await managedStore(req);
  res.json(await readStorePayment(req.scope, sellerId));
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, memberId } = await managedStore(req);
  const author = { type: "member" as const, id: memberId };
  res.json(await writeStorePayment(req.scope, sellerId, author, req.body));
}
