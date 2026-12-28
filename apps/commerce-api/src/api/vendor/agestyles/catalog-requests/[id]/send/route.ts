import type { MedusaResponse } from "@medusajs/framework/http";
import { announceCatalog, changeOwnRequest } from "../../../../../../lib/catalog-requests";
import type { CommissionRequest } from "../../../../../../lib/vendor-commissions";

/** The request reaches the administration. A second tap answers the same and notifies nobody. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const sent = await changeOwnRequest(req, (service, request) => service.send(request));
  if (sent) await announceCatalog(req.scope, { request_id: req.params.id, kind: "sent" });
  res.json({ sent: true });
}
