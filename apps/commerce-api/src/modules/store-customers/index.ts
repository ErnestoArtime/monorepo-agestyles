import { Module } from "@medusajs/framework/utils";
import StoreCustomersService from "./service";

export const STORE_CUSTOMERS_MODULE = "agestylesStoreCustomers";

/** Owns the table of «Clientes»; it is read and written by `lib/store-customers.ts`. */
export default Module(STORE_CUSTOMERS_MODULE, { service: StoreCustomersService });
