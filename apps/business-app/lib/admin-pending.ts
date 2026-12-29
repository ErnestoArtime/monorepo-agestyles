import type { IconName } from "@agestyles/icons";

/** What waits for a decision of the administration (AG-254), as the server counts it. */
export type PendingQueue =
  | "stores"
  | "payments"
  | "products"
  | "categories"
  | "catalogs"
  | "reviews"
  | "subdomains"
  | "plan_payments"
  | "plans_expired";
/** Null: that queue could not be counted. */
export type Pending = Record<PendingQueue, number | null>;

export const PENDING_ROWS: { queue: PendingQueue; label: string; icon: IconName; href: string }[] =
  [
    {
      queue: "stores",
      label: "Tiendas por aprobar",
      icon: "store",
      href: "/admin/tiendas?estado=pending_approval",
    },
    { queue: "payments", label: "Pagos por verificar", icon: "creditCard", href: "/admin/pedidos" },
    {
      queue: "products",
      label: "Productos en revisión",
      icon: "shieldCheck",
      href: "/admin/revision",
    },
    {
      queue: "categories",
      label: "Solicitudes de categoría",
      icon: "folderPlus",
      href: "/admin/categorias",
    },
    { queue: "catalogs", label: "Catálogos por preparar", icon: "boxes", href: "/admin/catalogos" },
    { queue: "reviews", label: "Opiniones denunciadas", icon: "star", href: "/admin/opiniones" },
    { queue: "subdomains", label: "Direcciones web", icon: "globe", href: "/admin/subdominios" },
    { queue: "plan_payments", label: "Pagos de planes", icon: "badge", href: "/admin/planes" },
    { queue: "plans_expired", label: "Planes vencidos", icon: "alert", href: "/admin/planes" },
  ];

export const pendingCount = (pending: Pending | null, queues: PendingQueue[] = []) =>
  queues.reduce((total, queue) => total + (pending?.[queue] ?? 0), 0);

/** Only the queues with something in them, or that could not be counted. */
export const pendingRows = (pending: Pending) =>
  PENDING_ROWS.map((row) => ({ ...row, count: pending[row.queue] })).filter(
    ({ count }) => count !== 0,
  );
