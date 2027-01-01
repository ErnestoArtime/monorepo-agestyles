/** What the administration did, in words (AG-254). Pure: the middleware stores it and a screen reads it. */
export const LOG_AREAS = {
  stores: "Tiendas",
  people: "Usuarios",
  orders: "Pedidos y pagos",
  products: "Productos",
  codifiers: "Codificadores",
  plans: "Planes",
  reviews: "Opiniones",
  settings: "Ajustes de la Tienda",
  other: "Otros",
} as const;
export type LogArea = keyof typeof LOG_AREAS;

/** Without its own line here, a new route is still recorded, under «Otros». */
const ACTIONS: [string, LogArea, string][] = [
  ["POST /admin/sellers/:id/approve", "stores", "Aprobó la tienda"],
  ["POST /admin/sellers/:id/suspend", "stores", "Suspendió la tienda"],
  ["POST /admin/sellers/:id/unsuspend", "stores", "Reactivó la tienda"],
  ["POST /admin/sellers/:id/terminate", "stores", "Cerró la tienda"],
  ["POST /admin/sellers/:id/unterminate", "stores", "Reabrió la tienda"],
  ["POST /admin/sellers/:id/members/invite", "stores", "Invitó a una persona al equipo"],
  ["POST /admin/agestyles/stores", "stores", "Creó una tienda para otra persona"],
  ["POST /admin/agestyles/stores/:id/manage", "stores", "Empezó a gestionar la tienda"],
  ["DELETE /admin/agestyles/stores/:id/manage", "stores", "Dejó de gestionar la tienda"],
  ["POST /admin/agestyles/stores/:id/reject", "stores", "Pidió cambios en la solicitud"],
  ["POST /admin/agestyles/stores/:id/profile", "stores", "Cambió nombre, imagen o dirección"],
  ["POST /admin/agestyles/stores/:id/owner-invite", "stores", "Invitó al propietario"],
  ["POST /admin/agestyles/announcements", "stores", "Escribió a las tiendas"],
  ["POST /admin/agestyles/stores/:id/info", "stores", "Cambió la información de la tienda"],
  ["POST /admin/agestyles/stores/:id/payment-details", "stores", "Cambió los datos de cobro"],
  ["POST /admin/agestyles/stores/:id/delete", "stores", "Eliminó la tienda"],
  ["POST /admin/agestyles/subdomains", "stores", "Decidió sobre una dirección web"],
  ["POST /admin/agestyles/people", "people", "Cambió los permisos de una persona"],
  ["POST /admin/invites", "people", "Invitó a un administrador"],
  ["POST /admin/invites/accept", "people", "Aceptó una invitación"],
  ["POST /admin/invites/:id/resend", "people", "Reenvió una invitación"],
  ["DELETE /admin/invites/:id", "people", "Retiró una invitación"],
  ["POST /admin/manual-payments/:id/verify", "orders", "Verificó un pago"],
  ["POST /admin/manual-payments/:id/reject", "orders", "Rechazó un comprobante"],
  ["POST /admin/agestyles/orders/:id/advance", "orders", "Avanzó la entrega"],
  ["POST /admin/agestyles/orders/:id/back", "orders", "Volvió a la etapa anterior"],
  ["POST /admin/agestyles/orders/:id/cancel", "orders", "Canceló el pedido"],
  ["POST /admin/agestyles/orders/:id/void-payment", "orders", "Anuló un cobro"],
  ["POST /admin/agestyles/orders/:id/collect", "orders", "Registró un cobro"],
  ["POST /admin/agestyles/orders/:id/note", "orders", "Escribió una nota interna"],
  ["POST /admin/agestyles/orders/:id/returns", "orders", "Tramitó una devolución"],
  ["POST /admin/agestyles/products/:id", "products", "Editó el producto"],
  ["POST /admin/agestyles/products/:id/withdraw", "products", "Retiró el producto de la venta"],
  ["POST /admin/agestyles/products/:id/publish", "products", "Volvió a publicar el producto"],
  ["POST /admin/agestyles/product-changes/:id", "products", "Decidió sobre cambios de producto"],
  ["POST /admin/products/:id/catalog-family", "products", "Asignó una familia al producto"],
  ["DELETE /admin/products/:id/catalog-family", "products", "Quitó la familia del producto"],
  ["POST /admin/agestyles/catalog-requests/:id", "products", "Actualizó un catálogo por preparar"],
  [
    "POST /admin/agestyles/catalog-requests/:id/products",
    "products",
    "Creó productos de un catálogo",
  ],
  [
    "POST /admin/agestyles/catalog-requests/:id/files/:id/read",
    "products",
    "Leyó un catálogo con IA",
  ],
  ["POST /admin/product-categories", "codifiers", "Creó una categoría"],
  ["POST /admin/product-categories/:id", "codifiers", "Cambió la categoría"],
  [
    "POST /admin/agestyles/codifiers/categories/:id/move",
    "codifiers",
    "Movió los productos de la categoría",
  ],
  ["DELETE /admin/agestyles/codifiers/categories/:id", "codifiers", "Borró una categoría"],
  [
    "POST /admin/agestyles/category-requests/:id",
    "codifiers",
    "Decidió sobre una solicitud de categoría",
  ],
  ["POST /admin/product-attributes", "codifiers", "Creó una lista de Codificadores"],
  ["POST /admin/product-attributes/:id", "codifiers", "Cambió una lista"],
  ["POST /admin/product-attributes/:id/values", "codifiers", "Añadió valores a la lista"],
  ["POST /admin/product-attributes/:id/values/:id", "codifiers", "Cambió un valor de la lista"],
  ["POST /admin/agestyles/codifiers/attributes/:id", "codifiers", "Cambió el nombre de la lista"],
  ["DELETE /admin/agestyles/codifiers/attributes/:id", "codifiers", "Eliminó una lista"],
  [
    "POST /admin/agestyles/codifiers/attributes/:id/values/:id",
    "codifiers",
    "Cambió el nombre de un valor",
  ],
  [
    "DELETE /admin/agestyles/codifiers/attributes/:id/values/:id",
    "codifiers",
    "Eliminó un valor de la lista",
  ],
  ["POST /admin/agestyles/codifiers/order", "codifiers", "Cambió el orden de una lista"],
  ["POST /admin/agestyles/codifiers/colors", "codifiers", "Preparó la lista de colores"],
  ["POST /admin/catalog-families", "codifiers", "Creó una familia de características"],
  ["POST /admin/catalog-families/:id", "codifiers", "Cambió una familia"],
  ["DELETE /admin/catalog-families/:id", "codifiers", "Eliminó una familia"],
  ["POST /admin/catalog-families/:id/versions", "codifiers", "Creó una versión de la familia"],
  [
    "POST /admin/catalog-families/:id/versions/:id/publish",
    "codifiers",
    "Publicó una versión de la familia",
  ],
  ["POST /admin/agestyles/plans", "plans", "Cambió los planes"],
  ["POST /admin/agestyles/reviews/:id", "reviews", "Moderó una opinión"],
  ["POST /admin/agestyles/home", "settings", "Cambió la portada de la Tienda"],
  ["POST /admin/agestyles/delivery", "settings", "Cambió las tarifas de entrega"],
  ["POST /admin/agestyles/delivery/options", "settings", "Aplicó las tarifas a las tiendas"],
  ["POST /admin/agestyles/currency", "settings", "Cambió la moneda y la tasa"],
  ["POST /admin/agestyles/exchange-rate", "settings", "Cambió la tasa"],
  ["POST /admin/agestyles/maintenance", "settings", "Cambió el mantenimiento"],
];
const BY_ACTION = new Map(ACTIONS.map(([action, area, label]) => [action, { area, label }]));

/** Not a decision over the marketplace: reading one's own notices and the file before its form. */
const SKIPPED = new Set(["POST /admin/agestyles/notifications/read", "POST /admin/uploads"]);

const ID = /^[a-z]{2,12}_[A-Za-z0-9_-]+$/;
/** Closed choices that explain the action; text a person wrote never gets here. */
const DETAILS = [
  "action",
  "decision",
  "status",
  "mode",
  "is_active",
  "enabled",
  "from",
  "method",
  "currency",
  "audience",
];
const TARGETS = [
  "seller_id",
  "seller_member_id",
  "order_id",
  "product_id",
  "customer_id",
  "user_id",
  "plan_id",
  // The list whose values are put in order, and the only store a notice goes to.
  "list",
  "audience",
];

/** Plans are told apart by a short name of their own, which a new one takes from its name. */
function planOf(input: Record<string, unknown>) {
  const plan = input.plan as { id?: unknown; name?: unknown } | null | undefined;
  const said = input.plan_id ?? plan?.id ?? plan?.name;
  return typeof said === "string"
    ? said
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
    : "";
}

export type LogEntry = {
  area: LogArea;
  action: string;
  target_id: string | null;
  detail: Record<string, string | boolean> | null;
};

export function describeWrite(method: string, path: string, body: unknown): LogEntry | null {
  const segments = path
    .replace(/[?#].*$/, "")
    .split("/")
    .slice(0, 12);
  const action = `${method.toUpperCase()} ${segments
    .map((part) => (ID.test(part) ? ":id" : part.slice(0, 60)))
    .join("/")
    .replace(/\/$/, "")}`;
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) || SKIPPED.has(action)) return null;
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const plan = action.endsWith("/agestyles/plans") ? planOf(input) : "";
  const detail = Object.fromEntries([
    ...DETAILS.flatMap((key) => {
      const value = input[key];
      return typeof value === "boolean" ||
        (typeof value === "string" && /^[a-z][a-z_]{1,30}$/.test(value))
        ? [[key, value]]
        : [];
    }),
    ...(plan ? [["plan", plan]] : []),
  ]);
  const named = TARGETS.map((key) => input[key]).find(
    (value) => typeof value === "string" && ID.test(value),
  ) as string | undefined;
  return {
    area: BY_ACTION.get(action)?.area ?? "other",
    action,
    target_id: segments.find((part) => ID.test(part)) ?? named ?? null,
    detail: Object.keys(detail).length ? detail : null,
  };
}

const CHOICES: Record<string, string> = {
  approve: "aprobado",
  approved: "aprobado",
  reject: "rechazado",
  rejected: "rechazado",
  merge: "usar una existente",
  hide: "ocultar",
  show: "mostrar",
  apply: "aplicar",
  restore: "restaurar",
  cash: "en efectivo",
  transfer: "por transferencia",
  grant_admin: "dar administración",
  revoke_admin: "quitar administración",
  add_to_store: "añadir a una tienda",
  change_role: "cambiar su rol",
  remove_from_store: "quitar de una tienda",
  make_owner: "hacer propietario",
  send_password_link: "enviar enlace de contraseña",
  block: "bloquear la cuenta",
  unblock: "desbloquear la cuenta",
  save_plan: "guardar un plan",
  delete_plan: "eliminar un plan",
  assign: "plan de una tienda",
  decide_payment: "decidir un pago",
  register_payment: "registrar un cobro",
  save_billing: "cómo se paga",
  all: "a todas",
  open: "a las abiertas",
};

/** «Moderó una opinión · ocultar». `plans` are the names of today; one deleted keeps its own. */
export function logLabel(
  action: string,
  detail?: Record<string, unknown> | null,
  plans?: ReadonlyMap<string, string>,
) {
  const label = BY_ACTION.get(action)?.label ?? "Otro cambio";
  const active = detail?.is_active;
  const extra =
    typeof active === "boolean" && !/^(Creó|Añadió)/.test(label)
      ? active
        ? "activar"
        : "desactivar"
      : CHOICES[
          String(detail?.decision ?? detail?.action ?? detail?.method ?? detail?.audience ?? "")
        ];
  const plan = detail?.plan ? `«${plans?.get(String(detail.plan)) ?? String(detail.plan)}»` : "";
  return [label, extra, plan].filter(Boolean).join(" · ");
}
