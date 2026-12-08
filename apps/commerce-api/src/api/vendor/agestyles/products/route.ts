import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, ProductStatus } from "@medusajs/framework/utils";
import { VendorCreateProduct } from "@mercurjs/core/api/vendor/products/validators";
import { createProductsWorkflow } from "@mercurjs/core/workflows";
import { requireProductCreationWithinPlan } from "../../../../lib/plans";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};

const createProductSchema = VendorCreateProduct();

export async function POST(req: ProductRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  const right = req.permissions?.products;
  if (req.permissions_enforced !== true || (right !== "edit" && right !== "manage")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite crear productos.");
  }

  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success || typeof parsed.data.title !== "string" || !parsed.data.title.trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const title = parsed.data.title.trim();
  const product = parsed.data;
  delete product.additional_data;
  await requireProductCreationWithinPlan(req.scope, sellerId, product);

  const publish = right === "manage";
  const {
    result: [created],
  } = await createProductsWorkflow(req.scope).run({
    input: {
      created_by: sellerId,
      products: [
        {
          ...product,
          title,
          status: publish ? ProductStatus.PUBLISHED : ProductStatus.PROPOSED,
          ...(publish ? { seller_ids: [sellerId] } : {}),
        },
      ],
    },
  });
  res.status(201).json({ product: { id: created.id, status: created.status } });
}
