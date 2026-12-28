import type { MedusaResponse } from "@medusajs/framework/http";
import {
  prepareSpecifications,
  specificationsView,
  type SpecificationRequest,
} from "../../../../../../lib/product-specifications";

/**
 * Características de un producto de esta tienda según la familia de su categoría (AG-28).
 * La tienda solo ve y edita sus propios productos (los que tiene en oferta); los valores se
 * validan en el servidor contra la versión publicada de la familia.
 */
export async function GET(req: SpecificationRequest, res: MedusaResponse) {
  res.json(await specificationsView(req, req.params.id));
}

export async function POST(req: SpecificationRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { specifications?: unknown };
  const save = await prepareSpecifications(req, req.params.id, body.specifications);
  res.json(await save());
}
