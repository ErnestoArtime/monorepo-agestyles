import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { claimGuestOrders } from "../../../../../lib/guest-orders";

export const AUTHENTICATE = true;

/** AG-255: moves those orders, with the session of the account and the link sent to its mailbox. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { token } = (req.body ?? {}) as { token?: unknown };
  res.json({ linked: await claimGuestOrders(req.scope, req.auth_context?.actor_id, token) });
}
