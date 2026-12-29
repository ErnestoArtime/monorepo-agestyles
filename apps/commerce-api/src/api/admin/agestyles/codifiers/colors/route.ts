import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { updateProductAttributesWorkflow } from "@mercurjs/core/workflows";
import { requireAdministrator } from "../../../../../lib/codifiers";
import { prepareColors, readColorList } from "../../../../../lib/color-list";
import { COLORS_READY, offeredColors } from "../../../../../lib/color-rules";

/**
 * Writes the usual colours into the shared list so that the administration can order, rename and
 * turn them off (AG-254). Until then the stores are offered them without being in the list. Safe
 * to repeat: a list already prepared is left as it is.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  requireAdministrator(req);
  const before = await readColorList(req.scope);
  if (!before?.metadata?.[COLORS_READY]) {
    const names = offeredColors(before);
    const { id } = names.length ? await prepareColors(req.scope, names) : { id: before!.id };
    const list = await readColorList(req.scope);
    await updateProductAttributesWorkflow(req.scope).run({
      input: {
        selector: { id },
        update: {
          metadata: {
            ...(list?.metadata ?? {}),
            agestyles_codifier: "color",
            [COLORS_READY]: true,
          },
        },
      } as never,
    });
  }
  res.json({ id: (await readColorList(req.scope))?.id ?? null });
}
