import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { announceCopy, composeAnnouncement } from "@agestyles/ai-studio";
import { z } from "zod";
import {
  finishAiRequest,
  monthlyLimit,
  requireAiAccess,
  reserveAiRequest,
  textProviders,
  usedThisMonth,
  type AiStudioRequest,
} from "../../../../../lib/ai-studio";
import { announceItems } from "../../../../../lib/product-announce";

const bodySchema = z
  .object({
    product_ids: z
      .array(z.string().regex(/^prod_[A-Za-z0-9]+$/))
      .min(1)
      .max(10),
  })
  .strict();

/**
 * «Texto para anunciar» (AG-228): a message for WhatsApp or Facebook with one or several products
 * of the store. The AI only writes the wording; name, price and link come from the server, and if
 * no provider answers the message is made with the store's own descriptions (`ai: false`).
 */
export async function POST(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await requireAiAccess(req);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige entre 1 y 10 productos.");
  }
  const items = await announceItems(req.scope, actor.sellerId, [
    ...new Set(parsed.data.product_ids),
  ]);
  const answer = async (copy: Parameters<typeof composeAnnouncement>[1]) =>
    res.json({
      text: composeAnnouncement(items, copy),
      ai: copy !== null,
      left: Math.max(0, monthlyLimit() - (await usedThisMonth(req, actor.sellerId))),
    });
  const providers = textProviders();
  if (!providers.length) return answer(null);

  const requestId = await reserveAiRequest(req, actor, "describe");
  let copy: Parameters<typeof composeAnnouncement>[1] = null;
  try {
    const { value, provider, model } = await announceCopy(items, providers, (url, init) =>
      fetch(url, init),
    );
    await finishAiRequest(req, requestId, { status: "ok", provider, model });
    copy = value;
  } catch (error) {
    await finishAiRequest(req, requestId, {
      status: "failed",
      error: (error as { attempts?: string[] }).attempts?.join(",") ?? (error as Error).message,
    });
  }
  await answer(copy);
}
