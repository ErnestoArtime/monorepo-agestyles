import type { MedusaResponse } from "@medusajs/framework/http";
import { catalogPim } from "../../../../../../lib/catalog-family-resolution";
import {
  prepareSpecifications,
  readSpecifications,
  type SpecificationRequest,
} from "../../../../../../lib/product-specifications";

/**
 * Características de un producto de esta tienda según la familia de su categoría (AG-28).
 * La tienda solo ve y edita sus propios productos (los que tiene en oferta); los valores se
 * validan en el servidor contra la versión publicada de la familia.
 */
export async function GET(req: SpecificationRequest, res: MedusaResponse) {
  const { actor, record, version } = await readSpecifications(req, req.params.id);
  if (!version) return res.json({ family: null, fields: [], specifications: {}, can_edit: false });
  const family = await catalogPim(req.scope).retrieveFamily(version.family_id);
  res.json({
    family: { id: family.id, name: family.name },
    version_id: version.id,
    fields: version.fields,
    specifications:
      (record.metadata?.catalog_specifications as Record<string, string> | undefined) ?? {},
    can_edit: actor.isManager,
  });
}

export async function POST(req: SpecificationRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { specifications?: unknown };
  const save = await prepareSpecifications(req, req.params.id, body.specifications);
  res.json(await save());
}
