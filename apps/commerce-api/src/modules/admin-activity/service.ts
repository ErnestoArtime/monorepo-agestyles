import { MedusaService } from "@medusajs/framework/utils";
import AdminLog from "./models/admin-log";

export default class AdminActivityService extends MedusaService({ AdminLog }) {}
