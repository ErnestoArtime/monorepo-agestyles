import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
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
import { queryGraph } from "../../../../../lib/vendor-commissions";

const draftSchema = z.object({
  category_id: z.string().regex(/^pcat_[A-Za-z0-9]+$/),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  brand: z.string().trim().max(60).optional(),
  category: z.string().trim().max(120).optional(),
});
const productSchema = z.object({ product_id: z.string().regex(/^prod_[A-Za-z0-9]+$/) });

type ProductRecord = {
  id: string;
  title: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  categories?: { id: string; name: string }[] | null;
};

/**
 * An existing product of this store (it has an offer from the seller), with what the prompt
 * needs. Other stores' products answer «not found», as in the specifications route.
 */
async function ownProduct(req: AiStudioRequest, sellerId: string, productId: string) {
  const { data } = await queryGraph(req).graph({
    entity: "offer",
    fields: ["product_id"],
    filters: { seller_id: sellerId, product_id: productId },
  });
  if (!(data as unknown[]).length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  const products = req.scope.resolve(Modules.PRODUCT) as unknown as {
    retrieveProduct(id: string, config?: Record<string, unknown>): Promise<ProductRecord>;
  };
  return products.retrieveProduct(productId, {
    select: ["id", "title", "description", "metadata"],
    relations: ["categories"],
  });
}

async function resolveInput(req: AiStudioRequest, sellerId: string) {
  const existing = productSchema.safeParse(req.body ?? {});
  if (existing.success) {
    const product = await ownProduct(req, sellerId, existing.data.product_id);
    const categories = product.categories ?? [];
    const version = await resolveFamilyVersion(
      req.scope,
      product.metadata,
      categories.map((item) => item.id),
    );
    return {
      version,
      product: {
        title: product.title.slice(0, 120),
        ...(product.description ? { description: product.description.slice(0, 2000) } : {}),
        ...(categories[0]?.name ? { category: categories[0].name } : {}),
      },
    };
  }
  const parsed = draftSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa el nombre y la categoría.");
  }
  const { category_id: categoryId, ...product } = parsed.data;
  return { version: await resolveFamilyVersion(req.scope, null, [categoryId]), product };
}

/**
 * «Sugerir características» (AG-127): proposes values for the fields of the category's family
 * from the name, brand and description the seller wrote («Nuevo producto», body with
 * `category_id`) or from an existing product of the store (`product_id`). Values that do not
 * fit a field are dropped; nothing is saved here, the seller confirms them before saving.
 * Counts as one use of the monthly quota.
 */
export async function POST(req: AiStudioRequest, res: MedusaResponse) {
  const actor = await requireAiAccess(req);
  const { version, product } = await resolveInput(req, actor.sellerId);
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
