import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import {
  parseSizeGuides,
  readSizeGuides,
  SizeGuideError,
  type SizeGuide,
} from "./size-guide-rules";

/** Where a store keeps its size guides (AG-256): the seller's metadata, like its sections. */
export const SIZE_GUIDES_KEY = "agestyles_size_guides";

type Scope = Pick<MedusaContainer, "resolve">;
type Graph = {
  graph(input: { entity: string; fields: string[]; filters: object }): Promise<{ data: any[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function sellerMetadata(scope: Scope, sellerId: string): Promise<Record<string, unknown>> {
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  return data[0].metadata ?? {};
}

/** The guides and the types of size of what the store sells, to choose from. */
export async function sizeGuidesResponse(scope: Scope, sellerId: string) {
  const [metadata, { data: offers }] = await Promise.all([
    sellerMetadata(scope, sellerId),
    graphOf(scope).graph({
      entity: "offer",
      fields: ["product.options.title"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const titles = offers.flatMap(({ product }) =>
    (product?.options ?? []).map((option: { title?: string | null }) => option.title?.trim() ?? ""),
  ) as string[];
  return {
    guides: readSizeGuides(metadata[SIZE_GUIDES_KEY]),
    size_types: [...new Set(titles.filter((title) => /^talla/i.test(title)))].sort((a, b) =>
      a.localeCompare(b, "es"),
    ),
  };
}

export async function writeSizeGuides(
  scope: Scope,
  sellerId: string,
  body: unknown,
): Promise<SizeGuide[]> {
  let guides: SizeGuide[];
  try {
    guides = parseSizeGuides(body);
  } catch (error) {
    if (error instanceof SizeGuideError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-size-guides:${sellerId}`,
    async () => {
      const metadata = await sellerMetadata(scope, sellerId);
      await updateSellersWorkflow(scope as MedusaContainer).run({
        input: {
          selector: { id: sellerId },
          update: { metadata: { ...metadata, [SIZE_GUIDES_KEY]: guides } },
        },
      });
    },
    { timeout: 10 },
  );
  return guides;
}
