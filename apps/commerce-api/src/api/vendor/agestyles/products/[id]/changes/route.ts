import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { isProductVisibleToSeller } from "@mercurjs/core/api/vendor/products/helpers";
import { sanitizeNullableRichText } from "@mercurjs/core/utils/sanitize-rich-text";
import { stageProductChangeWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import { productChangeActions, type CurrentProduct } from "../../../../../../lib/product-changes";
import {
  prepareSpecifications,
  type SpecificationRequest,
} from "../../../../../../lib/product-specifications";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

const name = z.string().trim().min(1).max(200);
const sku = z.string().trim().min(1).max(100);
const bodySchema = z
  .object({
    title: name.optional(),
    description: z.string().max(5000).nullish(),
    thumbnail: z.string().nullish(),
    images: z.array(z.object({ id: z.string().optional(), url: z.string().min(1) })).optional(),
    variants: z
      .object({
        update: z
          .array(z.object({ id: z.string(), title: name.optional(), sku: sku.nullish() }).strict())
          .max(100)
          .optional(),
        add: z
          .array(
            z
              .object({
                title: name,
                sku: sku.optional(),
                options: z.record(z.string(), z.string().min(1)).optional(),
              })
              .strict(),
          )
          .max(50)
          .optional(),
        remove: z.array(z.string()).max(100).optional(),
      })
      .strict()
      .optional(),
    specifications: z.unknown().optional(),
  })
  .strict();

/** The product when this member may use it from the selected store. */
async function authorize(req: ProductRequest, rights: string[]) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || !rights.includes(req.permissions?.products ?? "")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite editar productos.");
  }
  if (!(await isProductVisibleToSeller(req.scope, sellerId, req.params.id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  return {
    sellerId,
    query: req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph,
  };
}

async function hasPending(query: Graph, sellerId: string, productId: string) {
  const { data } = await query.graph({
    entity: "product_change",
    fields: ["id"],
    filters: { product_id: productId, created_by: sellerId, status: "pending" },
  });
  return data.length > 0;
}

/** Whether a request of this store is still waiting for AgeStyles: only one fits at a time. */
export async function GET(req: ProductRequest, res: MedusaResponse) {
  const { sellerId, query } = await authorize(req, ["view", "edit", "manage"]);
  res.json({ pending: await hasPending(query, sellerId, req.params.id) });
}

/**
 * Everything edited on the product sheet in one request. Name, photos and variants wait for
 * AgeStyles when the product is published and apply at once while it is a draft (Mercur's rule);
 * characteristics apply at once. All of it is checked before anything is written.
 */
export async function POST(req: ProductRequest, res: MedusaResponse) {
  const { sellerId, query } = await authorize(req, ["edit", "manage"]);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const { variants, specifications, description, ...product } = parsed.data;
  if (variants?.remove?.length && req.permissions?.products !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite retirar variantes.");
  }
  const productId = req.params.id;
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "description",
      "thumbnail",
      "images.id",
      "images.url",
      "variants.id",
      "variants.title",
      "variants.sku",
    ],
    filters: { id: productId },
  });
  let actions;
  try {
    actions = productChangeActions(data[0] as CurrentProduct, {
      product: {
        ...product,
        ...(description === undefined
          ? {}
          : { description: sanitizeNullableRichText(description) as string | null }),
      },
      update: variants?.update ?? [],
      add: variants?.add ?? [],
      remove: variants?.remove ?? [],
    });
  } catch (error) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, (error as Error).message);
  }
  const saveSpecifications =
    specifications === undefined
      ? null
      : await prepareSpecifications(req as SpecificationRequest, productId, specifications);
  if (actions.length && (await hasPending(query, sellerId, productId))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Este producto ya tiene cambios en revisión. Podrás enviar otros cuando AgeStyles los revise.",
    );
  }

  let status: string | null = null;
  if (actions.length) {
    const { result } = await stageProductChangeWorkflow(req.scope).run({
      input: { product_id: productId, created_by: sellerId, actions: actions as never },
    });
    // Drafts are confirmed inside the workflow, after the returned record was created.
    const { data: changes } = await query.graph({
      entity: "product_change",
      fields: ["status"],
      filters: { id: result.id },
    });
    status = changes[0]?.status === "pending" ? "pending" : "applied";
  }
  await saveSpecifications?.();
  res.status(status === "pending" ? 202 : 200).json({
    status,
    specifications_saved: !!saveSpecifications,
  });
}
