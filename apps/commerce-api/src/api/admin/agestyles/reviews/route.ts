import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parsePage } from "../../../../lib/review-rules";
import { adminReviews } from "../../../../lib/reviews";

/** Every review, the reported ones first; `filter` is `reported` or `hidden` (AG-224). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const page = parsePage(req.query as Record<string, unknown>);
  res.json(await adminReviews(req.scope, req.query.filter, page));
}
