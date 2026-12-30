import { Module } from "@medusajs/framework/utils";
import RestockAlertsService from "./service";

export const AGESTYLES_RESTOCK_ALERTS_MODULE = "agestylesRestockAlerts";

export { RestockAlertsService };
export {
  MAX_PENDING_PER_CUSTOMER,
  RestockValidationError,
  alertsByDefault,
  isProductId,
  isVariantId,
  parseRequestInput,
  parseWatchInput,
  summarizeDemand,
} from "./rules";
export type { ProductDemand, RestockRequestRecord, WatchMode } from "./rules";

export default Module(AGESTYLES_RESTOCK_ALERTS_MODULE, {
  service: RestockAlertsService,
});
