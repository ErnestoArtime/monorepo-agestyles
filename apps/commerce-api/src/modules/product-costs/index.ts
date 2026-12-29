import { Module } from "@medusajs/framework/utils";
import ProductCostsService from "./service";

export const PRODUCT_COSTS_MODULE = "agestylesProductCosts";

/** Owns the table of «Te costó»; it is read and written by `lib/product-costs.ts`. */
export default Module(PRODUCT_COSTS_MODULE, { service: ProductCostsService });
