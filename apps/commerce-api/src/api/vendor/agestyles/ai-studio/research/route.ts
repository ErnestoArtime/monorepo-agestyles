import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import { completeText, researchProduct } from "@agestyles/ai-studio";
import {
  finishAiRequest,
  requireAiAccess,
  reserveAiRequest,
  searchProviders,
  textProviders,
  toMedusaError,
  type AiStudioRequest,
} from "../../../../../lib/ai-studio";

/** Only the product's name, brand and type leave AgeStyles for the search engine; never the seller's notes. */
const researchBodySchema = z.object({
  title: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(60).optional(),
  category: z.string().trim().max(60).optional(),
});

/**
 * «Buscar datos del producto»: searches the web, then lists facts with the page each comes from.
 * The answer always says whether the web was searched and with which query; nothing is applied
 * to the product here, the person confirms each fact in the app. Counts as one use of the quota.
 */
export async function POST(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await requireAiAccess(req);
  const parsed = researchBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
    );
  }
  const providers = textProviders();
  const search = searchProviders();
  if (!providers.length || !search.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Product search is not configured.");
  }
  const requestId = await reserveAiRequest(req, actor, "describe");
  try {
    const result = await researchProduct(
      parsed.data,
      {
        search,
        complete: (prompt) => completeText(providers, prompt, (url, init) => fetch(url, init)),
      },
      (url, init) => fetch(url, init),
    );
    await finishAiRequest(req, requestId, { status: "ok", provider: "web-search" });
    res.json({
      searched: result.searched,
      query: result.query,
      note: result.note,
      facts: result.facts,
      sources: result.sources.map(({ title, url }) => ({ title, url })),
    });
  } catch (error) {
    await finishAiRequest(req, requestId, {
      status: "failed",
      error: (error as Error).message,
    });
    throw toMedusaError(error);
  }
}
