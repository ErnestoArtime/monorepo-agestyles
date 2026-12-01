import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import {
  deliveryOptionsStatus,
  readDeliverySettings,
  writeDeliverySettings,
} from "../../../../lib/delivery";

/** Marketplace delivery prices (AG-77). `/admin` routes require an administration session. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const [settings, options] = await Promise.all([
    readDeliverySettings(req.scope),
    deliveryOptionsStatus(req.scope),
  ]);
  res.json({ settings, options });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const settings = await writeDeliverySettings(req.scope, req.body);
  res.json({ settings, options: await deliveryOptionsStatus(req.scope) });
}
