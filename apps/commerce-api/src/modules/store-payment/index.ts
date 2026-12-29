import { Module } from "@medusajs/framework/utils";
import StorePaymentService from "./service";

export const STORE_PAYMENT_MODULE = "agestylesStorePayment";

/** Owns the table of «Cómo te pagan»; it is read and written by `lib/store-payment.ts`. */
export default Module(STORE_PAYMENT_MODULE, { service: StorePaymentService });
