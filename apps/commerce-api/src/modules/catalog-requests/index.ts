import { Module } from "@medusajs/framework/utils";
import CatalogRequestsService from "./service";

export const AGESTYLES_CATALOG_REQUESTS_MODULE = "agestylesCatalogRequests";

export default Module(AGESTYLES_CATALOG_REQUESTS_MODULE, { service: CatalogRequestsService });
