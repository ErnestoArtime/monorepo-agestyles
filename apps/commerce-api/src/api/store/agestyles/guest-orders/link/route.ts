import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { sendGuestOrdersLink } from "../../../../../lib/guest-orders";

export const AUTHENTICATE = true;

/** AG-255: emails the link that moves the orders bought without account to this one. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await sendGuestOrdersLink(req.scope, req.auth_context?.actor_id);
  res.json({ sent: true });
}
