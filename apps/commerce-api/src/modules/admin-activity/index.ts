import { Module } from "@medusajs/framework/utils";
import AdminActivityService from "./service";

export const ADMIN_ACTIVITY_MODULE = "agestylesAdminActivity";

/** Owns the table of what the administration did; `lib/admin-log.ts` writes and reads it (AG-254). */
export default Module(ADMIN_ACTIVITY_MODULE, { service: AdminActivityService });
