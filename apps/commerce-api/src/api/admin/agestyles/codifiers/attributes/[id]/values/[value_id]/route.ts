import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, toHandle } from "@medusajs/framework/utils";
import {
  deleteProductAttributeValuesWorkflow,
  updateProductAttributeValuesWorkflow,
  upsertProductAttributeValuesWorkflow,
} from "@mercurjs/core/workflows";
import {
  cleanName,
  inUseMessage,
  sameName,
  sizeNameProblem,
} from "../../../../../../../../lib/codifier-rules";
import {
  attributeUsage,
  type CodifierKind,
  codifierList,
  guarded,
  invalid,
  refuse,
  requireAdministrator,
} from "../../../../../../../../lib/codifiers";

async function valueOf(req: AuthenticatedMedusaRequest<unknown>, kinds: CodifierKind[]) {
  requireAdministrator(req);
  const list = await codifierList(req.scope, req.params.id, kinds);
  const value = list.values.find(({ id }) => id === req.params.value_id);
  if (!value)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ya no está en la lista: se eliminó antes.");
  const usage = await attributeUsage(req.scope, list.id);
  return { list, value, count: usage.values[value.id] ?? 0 };
}

/**
 * Renames a size or a colour that no product uses (AG-243). The name of a size is the value of an option in
 * the variants: Medusa replaces that value by another one instead of renaming it, and refuses when
 * a product has it. Brands have no option and are renamed through Mercur's own route.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<{ name?: unknown }>,
  res: MedusaResponse,
) {
  const { list, value, count } = await valueOf(req, ["size", "color"]);
  const name = cleanName(req.body?.name);
  const color = list.metadata?.agestyles_codifier === "color";
  const problem = color && !name ? "Escribe el nombre del color." : sizeNameProblem(name);
  if (problem) invalid(problem);
  if (name !== value.name) {
    if (count) refuse(inUseMessage(count, color ? "lo" : "la", "cambiar su nombre"));
    const handle = toHandle(name);
    if (
      list.values.some(
        (other) => other.id !== value.id && (sameName(other.name, name) || other.handle === handle),
      )
    )
      invalid(color ? "Ese color ya está en la lista." : "Esa talla ya está en la lista.");
    // Mercur's plain update leaves the size pointing at the option value it has just removed. This
    // one creates the new value and points at it; the second call takes the old one out.
    await upsertProductAttributeValuesWorkflow(req.scope).run({
      input: { attribute_id: list.id, values: [{ id: value.id, name }] },
    });
    await guarded(() =>
      updateProductAttributeValuesWorkflow(req.scope).run({
        input: { selector: { id: value.id, attribute_id: list.id }, update: { handle } },
      }),
    );
  }
  res.json({ id: value.id, name });
}

/** Deletes a size, a brand or a colour that no product uses. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { list, value, count } = await valueOf(req, ["size", "brand", "color"]);
  const article = list.metadata?.agestyles_codifier === "color" ? "lo" : "la";
  if (count) refuse(inUseMessage(count, article));
  await guarded(() =>
    deleteProductAttributeValuesWorkflow(req.scope).run({ input: { ids: [value.id] } }),
  );
  res.json({ id: value.id, deleted: true });
}
