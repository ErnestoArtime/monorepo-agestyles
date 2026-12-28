import { MedusaService } from "@medusajs/framework/utils";
import StoreCustomer from "./models/store-customer";

export default class StoreCustomersService extends MedusaService({ StoreCustomer }) {}
