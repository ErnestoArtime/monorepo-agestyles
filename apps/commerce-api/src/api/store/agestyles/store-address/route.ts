import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { storeByOldHandle } from "../../../../lib/store-handle";
import { resolveApprovedSubdomain } from "../../../../lib/store-subdomain";

/**
 * AG-125: `GET /store/agestyles/store-address?name=lacasita` → `{ handle }` of the open store
 * with that approved address, for Catálogo's routing by host. Unknown, pending or rejected
 * names answer 404. Public: it only reveals what the store's own address already shows.
 * AG-253: `?antes=dulces-01mb…` → the address that store has now, for links already shared.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const name = typeof req.query.name === "string" ? req.query.name.trim().toLowerCase() : "";
  if (typeof req.query.antes === "string") {
    const store = await storeByOldHandle(req.scope, req.query.antes);
    if (!store) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store address not found.");
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json({ handle: store.handle });
    return;
  }
  const handle = /^[a-z0-9-]{3,30}$/.test(name)
    ? await resolveApprovedSubdomain(req.scope, name)
    : null;
  if (!handle) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store address not found.");
  res.setHeader("Cache-Control", "public, max-age=60");
  res.json({ handle });
}
