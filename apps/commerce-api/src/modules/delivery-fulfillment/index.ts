import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import { AgeStylesDeliveryService } from "./service";

export default ModuleProvider(Modules.FULFILLMENT, { services: [AgeStylesDeliveryService] });
