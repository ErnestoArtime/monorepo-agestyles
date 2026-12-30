import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { manageStore, stopManaging } from "../../../../../../lib/store-membership";

/** «Gestionar esta tienda» (AG-253): always for who asks, never for another person. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.json(await manageStore(req));
}

/** «Dejar de gestionarla». */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await stopManaging(req));
}
