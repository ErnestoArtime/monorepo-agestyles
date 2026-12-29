import { model } from "@medusajs/framework/utils";

/**
 * One row per change the administration made (AG-254): who, what and on what. Never the body of the
 * request, which may hold personal data or a password: only its closed choices (`detail`).
 */
const AdminLog = model
  .define("agestyles_admin_log", {
    id: model.id({ prefix: "alog" }).primaryKey(),
    actor_id: model.text(),
    area: model.text(),
    /** «POST /admin/sellers/:id/suspend». */
    action: model.text(),
    target_id: model.text().nullable(),
    detail: model.json().nullable(),
  })
  .indexes([
    { name: "IDX_agestyles_admin_log_created", on: ["created_at"], unique: false },
    { name: "IDX_agestyles_admin_log_target", on: ["target_id"], unique: false },
  ]);

export default AdminLog;
