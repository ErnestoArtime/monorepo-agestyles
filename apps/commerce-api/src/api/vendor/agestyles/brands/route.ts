import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { createProductAttributeValuesWorkflow } from "@mercurjs/core/workflows";
import { brandKey, brandList } from "../../../../lib/product-brands";
import { runsStore } from "../../../../lib/product-ownership";
import { z } from "zod";

type Request = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};
function authorize(req: Request) {
  const seller = req.seller_context?.seller_id;
  if (
    !seller ||
    !req.auth_context?.actor_id ||
    req.permissions_enforced !== true ||
    !["edit", "manage"].includes(req.permissions?.products ?? "")
  )
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite gestionar productos.");
  return seller;
}
export async function GET(req: Request, res: MedusaResponse) {
  authorize(req);
  const list = await brandList(req.scope);
  res.json({
    attribute: list
      ? {
          id: list.id,
          values: list.values
            .filter((v) => v.is_active !== false)
            .map(({ id, name }) => ({ id, name })),
        }
      : null,
  });
}
export async function POST(req: Request, res: MedusaResponse) {
  const seller = authorize(req);
  if (
    req.permissions?.products !== "manage" ||
    !(await runsStore(req.scope, seller, req.auth_context.actor_id))
  )
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda pueden añadir marcas.",
    );
  const parsed = z
    .object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .regex(/^[^<>\p{Cc}]+$/u),
    })
    .strict()
    .safeParse(req.body);
  if (!parsed.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa el nombre de la marca.");
  const name = parsed.data.name.replace(/\s+/g, " ").normalize("NFC");
  const value = await req.scope.resolve(Modules.LOCKING).execute(
    "agestyles-add-brand",
    async () => {
      const list = await brandList(req.scope);
      if (!list)
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Activa Marcas en Administración.");
      const match = list.values.find((v) => brandKey(v.name) === brandKey(name));
      if (match?.is_active === false)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "La marca está desactivada. Solicita su reactivación.",
        );
      if (match) return match;
      const { result } = await createProductAttributeValuesWorkflow(req.scope).run({
        input: {
          attribute_id: list.id,
          values: [{ name, rank: list.values.length, is_active: true }],
        },
      });
      return result[0]!;
    },
    { timeout: 10 },
  );
  res.json({ value: { id: value.id, name: value.name } });
}
