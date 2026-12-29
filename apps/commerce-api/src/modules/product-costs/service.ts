import { MedusaService } from "@medusajs/framework/utils";
import ProductCost from "./models/product-cost";

export default class ProductCostsService extends MedusaService({ ProductCost }) {}
