import type { MedusaResponse } from "@medusajs/framework/http";
import { labProductHttp } from "../../../../../lib/seller-product-lab-http";
import type { LabProductRequest } from "../../../../../lib/seller-product-lab-reader";
export async function POST(req: LabProductRequest, res: MedusaResponse) {
  return labProductHttp(req, res, "export");
}
