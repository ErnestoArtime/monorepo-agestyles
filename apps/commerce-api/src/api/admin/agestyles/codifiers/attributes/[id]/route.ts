import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  deleteProductAttributesWorkflow,
  updateProductAttributesWorkflow,
} from "@mercurjs/core/workflows";
import {
  cleanName,
  inUseMessage,
  sameName,
  sizeTypeNameProblem,
} from "../../../../../../lib/codifier-rules";
import {
  attributeUsage,
  codifierList,
  guarded,
  invalid,
  refuse,
  requireAdministrator,
} from "../../../../../../lib/codifiers";

/** How many products use a list of sizes, brands or colours, and each of its values (AG-243). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const list = await codifierList(req.scope, req.params.id, ["size", "brand", "color"]);
  res.json(await attributeUsage(req.scope, list.id));
}

/** Renames a type of size. Mercur renames its option too, so its products show the new name. */
export async function POST(
  req: AuthenticatedMedusaRequest<{ name?: unknown }>,
  res: MedusaResponse,
) {
  requireAdministrator(req);
  const list = await codifierList(req.scope, req.params.id, ["size"]);
  const name = cleanName(req.body?.name);
  const problem = sizeTypeNameProblem(name);
  if (problem) invalid(problem);
  if (name !== list.name) {
    const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product_attribute",
      fields: ["id", "name"],
      filters: { product_id: null },
    });
    if (data.some((other) => other.id !== list.id && sameName(String(other.name), name)))
      invalid("Ese nombre ya está en otra lista.");
    await updateProductAttributesWorkflow(req.scope).run({
      input: { selector: { id: list.id }, update: { name } },
    });
  }
  res.json({ id: list.id, name });
}

/** Deletes a type of size that no product uses. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const list = await codifierList(req.scope, req.params.id, ["size"]);
  const { products } = await attributeUsage(req.scope, list.id);
  if (products) refuse(inUseMessage(products, "lo"));
  await guarded(() =>
    deleteProductAttributesWorkflow(req.scope).run({ input: { ids: [list.id] } }),
  );
  res.json({ id: list.id, deleted: true });
}
