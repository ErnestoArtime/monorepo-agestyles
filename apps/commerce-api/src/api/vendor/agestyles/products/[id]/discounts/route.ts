import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { isProductVisibleToSeller } from "@mercurjs/core/api/vendor/products/helpers";
import { z } from "zod";
import { changeDiscounts, readDiscounts } from "../../../../../../lib/offer-discounts";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { offers?: string };
  permissions_enforced?: boolean;
};

const variant_ids = z.array(z.string().min(1)).min(1).max(100);
const reduced = { amount: z.number().optional(), percent: z.number().optional() };
const bodySchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("sale"),
      variant_ids,
      ...reduced,
      starts_on: z.string().optional(),
      ends_on: z.string().optional(),
      hide_end: z.boolean().optional(),
    })
    .strict(),
  z.object({ action: z.literal("end_sale"), variant_ids }).strict(),
  z
    .object({
      action: z.literal("tiers"),
      variant_ids,
      tiers: z.array(z.object({ min_quantity: z.number(), ...reduced }).strict()).max(10),
    })
    .strict(),
]);

/** The same rights as changing a price (AG-180), and only over the store's own offers. */
async function authorize(req: ProductRequest, rights: string[]) {
  const sellerId = req.seller_context?.seller_id;
  const memberId = req.auth_context?.actor_id;
  if (!sellerId || !memberId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || !rights.includes(req.permissions?.offers ?? "")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cambiar precios.");
  }
  if (!(await isProductVisibleToSeller(req.scope, sellerId, req.params.id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  return { sellerId, memberId };
}

async function respond(req: ProductRequest, res: MedusaResponse, sellerId: string) {
  const rows = await readDiscounts(req.scope, { product_id: req.params.id, seller_id: sellerId });
  res.json({
    discounts: rows.map(({ variant_id, offer_id, price, sale, tiers }) => ({
      variant_id,
      offer_id,
      price,
      sale,
      tiers,
    })),
  });
}

export async function GET(req: ProductRequest, res: MedusaResponse) {
  const { sellerId } = await authorize(req, ["view", "edit", "manage"]);
  await respond(req, res, sellerId);
}

export async function POST(req: ProductRequest, res: MedusaResponse) {
  const actor = await authorize(req, ["edit", "manage"]);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la rebaja.");
  }
  await changeDiscounts(req.scope, actor, req.params.id, parsed.data);
  await respond(req, res, actor.sellerId);
}
