import { MedusaService, Module } from "@medusajs/framework/utils";
import StoreApplication from "./models/store-application";

export class MerchantOnboardingService extends MedusaService({ StoreApplication }) {}

export const MERCHANT_ONBOARDING_MODULE = "agestylesMerchantOnboarding";

export default Module(MERCHANT_ONBOARDING_MODULE, { service: MerchantOnboardingService });
