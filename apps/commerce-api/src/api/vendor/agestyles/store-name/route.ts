import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { managedStore } from "../../../../lib/store-manager";
import { renameStore } from "../../../../lib/store-name";

/** Changes the name of the selected store (AG-257); the administration is told. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await managedStore(req);
  const { name } = (req.body ?? {}) as { name?: unknown };
  res.json({ name: await renameStore(req.scope, sellerId, name) });
}
