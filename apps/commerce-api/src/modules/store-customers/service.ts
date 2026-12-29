import { MedusaService } from "@medusajs/framework/utils";
import OrderNote from "./models/order-note";
import StoreCustomer from "./models/store-customer";

export default class StoreCustomersService extends MedusaService({ StoreCustomer, OrderNote }) {}
