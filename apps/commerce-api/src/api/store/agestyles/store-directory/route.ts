import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listPublicDirectory } from "../../../../lib/store-directory";

/** Public directory of open stores for the «Tiendas» screens (AG-80). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const stores = await listPublicDirectory(req.scope);
  res.setHeader("cache-control", "public, max-age=60");
  res.json({ stores });
}
