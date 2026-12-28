import type { MedusaResponse } from "@medusajs/framework/http";
import {
  backgroundRemoverUrl,
  mediaBaseUrl,
  monthlyLimit,
  readsPhotos,
  resolveAiActor,
  searchProviders,
  textProviders,
  usedThisMonth,
  type AiStudioRequest,
} from "../../../../lib/ai-studio";

/** What AI Studio can do for this member and store right now. Never exposes keys. */
export async function GET(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await resolveAiActor(req);
  const providers = textProviders();
  res.json({
    allowed: actor.allowed,
    describe: providers.length > 0,
    photo_products: readsPhotos() && !!mediaBaseUrl(),
    remove_background: !!backgroundRemoverUrl() && !!mediaBaseUrl(),
    studio_photo: !!backgroundRemoverUrl() && !!mediaBaseUrl(),
    research: providers.length > 0 && searchProviders().length > 0,
    providers: providers.map((provider) => provider.name),
    used: await usedThisMonth(req, actor.sellerId),
    limit: monthlyLimit(),
  });
}
