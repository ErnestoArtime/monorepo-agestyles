import type { MedusaResponse } from "@medusajs/framework/http";
import { announceCatalog, changeOwnRequest } from "../../../../../../lib/catalog-requests";
import type { CommissionRequest } from "../../../../../../lib/vendor-commissions";

/** The store answers the administration, with a message, more links or files already uploaded. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const message = await changeOwnRequest(req, (service, request, memberId) =>
    service.reply(request, memberId, req.body),
  );
  if (message)
    await announceCatalog(req.scope, {
      request_id: req.params.id,
      kind: "reply",
      message_id: message.id,
    });
  res.json({ sent: true });
}
