import { MedusaService, Module } from "@medusajs/framework/utils";
import AdminReturnAttempt from "./models/admin-return-attempt";

export const ADMIN_RETURN_ATTEMPTS = "agestylesAdminReturnAttempts";

export class AdminReturnAttemptsService extends MedusaService({ AdminReturnAttempt }) {}

export default Module(ADMIN_RETURN_ATTEMPTS, { service: AdminReturnAttemptsService });
