import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { productFromPhoto } from "@agestyles/ai-studio";
import { z } from "zod";
import {
  finishAiRequest,
  monthlyLimit,
  readOwnMedia,
  readsPhotos,
  requireAiAccess,
  reserveAiRequest,
  textProviders,
  toMedusaError,
  usedThisMonth,
  type AiStudioRequest,
} from "../../../../../lib/ai-studio";
import { categoryOptions, type CategoryRow } from "../../../../../lib/product-aids-rules";
import { queryGraph } from "../../../../../lib/vendor-commissions";

const bodySchema = z.object({ image_url: z.string().trim().min(1).max(2048) }).strict();

/**
 * «Productos desde fotos» (AG-228): what one uploaded photo shows, as a proposal of name,
 * description and category. One photo per request, so one that fails does not lose the others and
 * can be tried again. Each one counts as one use of the monthly quota; nothing is created here.
 */
export async function POST(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await requireAiAccess(req);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige una foto.");
  }
  if (!readsPhotos()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "AI Studio text provider is not configured.",
    );
  }
  const [photo, { data: categories }] = await Promise.all([
    readOwnMedia(req, parsed.data.image_url),
    queryGraph(req).graph({
      entity: "product_category",
      fields: ["id", "name", "parent_category_id", "is_active", "is_internal"],
    }),
  ]);
  const requestId = await reserveAiRequest(req, actor, "describe");
  try {
    const { value, provider, model } = await productFromPhoto(
      { mimeType: photo.mimeType, base64: photo.bytes.toString("base64") },
      categoryOptions(categories as unknown as CategoryRow[]),
      textProviders(),
      (url, init) => fetch(url, init),
    );
    await finishAiRequest(req, requestId, { status: "ok", provider, model });
    res.json({
      proposal: {
        ...value,
        review: value.review.map(({ rule, detail }) => ({ rule, detail })),
      },
      left: Math.max(0, monthlyLimit() - (await usedThisMonth(req, actor.sellerId))),
    });
  } catch (error) {
    await finishAiRequest(req, requestId, {
      status: "failed",
      error: (error as { attempts?: string[] }).attempts?.join(",") ?? (error as Error).message,
    });
    throw toMedusaError(error);
  }
}
