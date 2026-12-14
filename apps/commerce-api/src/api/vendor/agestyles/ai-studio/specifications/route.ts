import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import {
  AiStudioError,
  buildSpecificationPrompt,
  completeText,
  parseSpecificationSuggestions,
} from "@agestyles/ai-studio";
import { resolveFamilyVersion } from "../../../../../lib/catalog-family-resolution";
import {
  finishAiRequest,
  requireAiAccess,
  reserveAiRequest,
  textProviders,
  toMedusaError,
  type AiStudioRequest,
} from "../../../../../lib/ai-studio";

const bodySchema = z.object({
  category_id: z.string().regex(/^pcat_[A-Za-z0-9]+$/),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  brand: z.string().trim().max(60).optional(),
  category: z.string().trim().max(120).optional(),
});

/**
 * «Sugerir características» (AG-127): proposes values for the fields of the category's family
 * from the name, brand and description the seller wrote. Values that do not fit a field are
 * dropped; nothing is saved here, the seller confirms them in «Nuevo producto» or the product.
 * Counts as one use of the monthly quota.
 */
export async function POST(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await requireAiAccess(req);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa el nombre y la categoría.");
  }
  const { category_id: categoryId, ...product } = parsed.data;
  const version = await resolveFamilyVersion(req.scope, null, [categoryId]);
  if (!version) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "La categoría elegida no tiene características.",
    );
  }
  const providers = textProviders();
  if (!providers.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "AI Studio text provider is not configured.",
    );
  }
  const fields = version.fields.filter((field) => field.visible !== false);
  const requestId = await reserveAiRequest(req, actor, "describe");
  try {
    const reply = await completeText(
      providers,
      buildSpecificationPrompt(fields, product),
      (url, init) => fetch(url, init),
    );
    if (reply === null) {
      throw new AiStudioError("Every AI provider failed.", "providers_failed");
    }
    const suggestions = parseSpecificationSuggestions(reply, fields);
    await finishAiRequest(req, requestId, { status: "ok", provider: "text-chain" });
    res.json({ version_id: version.id, suggestions });
  } catch (error) {
    await finishAiRequest(req, requestId, { status: "failed", error: (error as Error).message });
    throw toMedusaError(error);
  }
}
