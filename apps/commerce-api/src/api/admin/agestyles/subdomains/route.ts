import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { decideSubdomain, listSubdomainRequests } from "../../../../lib/store-subdomain";
import { notifySafely, notifySellerMembers } from "../../../../lib/notifications";
import { isSellerId } from "../../../../lib/store-info";

const DOMAIN = process.env.AGESTYLES_STORE_DOMAIN || null;

/** Marketplace administration: every store's address request (Medusa protects /admin). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await listSubdomainRequests(req.scope, DOMAIN));
}

/** Approve or reject one store's request: `{ seller_id, decision, reason? }`. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { seller_id?: unknown };
  if (!isSellerId(body.seller_id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
  }
  const sellerId = body.seller_id;
  const decided = await decideSubdomain(req.scope, sellerId, req.body);
  await notifySafely("seller_subdomain_resolved", () =>
    notifySellerMembers(req.scope, {
      event_code: "seller_subdomain_resolved",
      seller_id: sellerId,
      params: {
        name: decided.name,
        outcome: decided.approved ? "approved" : "rejected",
        reason: decided.reason,
      },
      key: ["seller_subdomain_resolved", sellerId, new Date().toISOString()],
    }),
  );
  res.json(await listSubdomainRequests(req.scope, DOMAIN));
}
