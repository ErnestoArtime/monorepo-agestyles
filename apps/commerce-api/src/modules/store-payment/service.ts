import { MedusaService } from "@medusajs/framework/utils";
import StorePayment from "./models/store-payment";

export default class StorePaymentService extends MedusaService({ StorePayment }) {}
