import type { ModuleKey } from "@agestyles/api-client/plans";
import type { IconName } from "@agestyles/icons";
import type { PendingQueue } from "./admin-pending";
import { hasPermission } from "./permissions";
import { ADMINISTRATION_ROLE } from "./roles";

/**
 * Every section of Negocio, once: its name, its icon and who has something to do in it. The menu,
 * the page headers and «Más» read it, so a section is called the same everywhere (AG-210).
 */
export type AppSection = {
  label: string;
  icon: IconName;
  href: string;
  match: (path: string) => boolean;
  /** What waits in it for the administration, counted by the server (AG-254). */
  pending?: PendingQueue[];
  /** Module of the store's plan it belongs to (AG-82); not listed when it is not included. */
  module?: ModuleKey;
};
export type SectionGroup = {
  title: string;
  icon: IconName;
  items: AppSection[];
  /** Shown open until another one is, for the ones used most. */
  open?: true;
};

type Member = Parameters<typeof hasPermission>[0] & { role_id?: string };

/** The owner and the store's administration: the only ones the server lets change the store. */
export const managesStore = (member: Member | null) =>
  Boolean(member?.is_owner || member?.role_id === ADMINISTRATION_ROLE);

const at =
  (...paths: string[]) =>
  (path: string) =>
    paths.some((start) => path === start || path.startsWith(`${start}/`));

/**
 * The sections of one store for one person. What a role could only look at, because the server
 * would refuse any change, is not listed (AG-209).
 */
export function storeSections(member: Member | null, commissions: boolean): SectionGroup[] {
  const manager = managesStore(member);
  const products = hasPermission(member, "products");
  const orders = hasPermission(member, "orders");
  const inventory = hasPermission(member, "inventory_items");
  const reviews = hasPermission(member, "reviews");
  const when = (shown: boolean, ...items: AppSection[]) => (shown ? items : []);
  return [
    {
      title: "Día a día",
      icon: "home" as const,
      items: [
        {
          label: "Resumen",
          icon: "home" as const,
          href: "/(tabs)",
          match: (p: string) => !p || p === "/",
        },
        ...when(orders, {
          label: "Pedidos",
          icon: "list",
          href: "/(tabs)/orders",
          match: at("/orders", "/agent-sale", "/manual-sale", "/pending-sales"),
        }),
        ...when(products, {
          label: "Productos",
          icon: "package",
          href: "/(tabs)/products",
          match: at("/products", "/product-new", "/product-photos"),
        }),
        ...when(inventory, {
          label: "Inventario",
          icon: "warehouse",
          href: "/(tabs)/inventory",
          match: at("/inventory"),
        }),
        ...when(reviews, {
          label: "Opiniones",
          icon: "star",
          href: "/store-reviews",
          match: at("/store-reviews"),
        }),
      ],
    },
    {
      title: "Existencias y ventas",
      icon: "boxes" as const,
      items: [
        ...when(orders, {
          label: "Clientes",
          icon: "users",
          href: "/store-customers",
          match: at("/store-customers", "/store-customer"),
        }),
        ...when(inventory, {
          label: "Movimientos",
          icon: "history",
          href: "/movements",
          match: at("/movements"),
        }),
        ...when(products, {
          label: "Agotados y reposición",
          icon: "packageOut",
          href: "/store-restock",
          match: at("/store-restock"),
        }),
        ...when(orders || manager, {
          label: "Análisis",
          module: "analytics",
          icon: "chart",
          href: "/analytics",
          match: at("/analytics"),
        }),
        ...when(commissions, {
          label: "Comisiones",
          module: "sales_agents",
          icon: "wallet",
          href: "/commissions",
          match: at("/commissions"),
        }),
        ...when(manager, {
          label: "Cupones",
          module: "coupons",
          icon: "ticket",
          href: "/store-coupons",
          match: at("/store-coupons"),
        }),
      ],
    },
    {
      title: "Configurar tienda",
      icon: "settings" as const,
      items: when(
        manager,
        ...when(manager, {
          label: "Primeros pasos",
          icon: "listChecks",
          href: "/store-setup",
          match: at("/store-setup"),
        }),
        {
          label: "Información de la tienda",
          icon: "info",
          href: "/store-info",
          match: at("/store-info"),
        },
        {
          label: "Entrega y recogida",
          icon: "truck",
          href: "/store-delivery",
          match: at("/store-delivery"),
        },
        {
          label: "Guía de tallas",
          icon: "ruler",
          href: "/store-size-guides",
          match: at("/store-size-guides"),
        },
        {
          label: "Vacaciones y cierre",
          icon: "sun",
          href: "/store-closure",
          match: at("/store-closure"),
        },
        {
          label: "Cómo te pagan",
          icon: "creditCard",
          href: "/store-payment",
          match: at("/store-payment"),
        },
        {
          label: "Moneda y tasa",
          icon: "coins",
          href: "/store-currency",
          match: at("/store-currency", "/cup-prices"),
        },
      ),
    },
    {
      title: "Página pública",
      icon: "store" as const,
      items: [
        ...when(
          manager,
          {
            label: "Nombre, logo y descripción",
            icon: "image",
            href: "/store-profile",
            match: at("/store-profile"),
          },
          {
            label: "Diseño",
            module: "store_design",
            icon: "palette",
            href: "/store-template",
            match: at("/store-template"),
          },
          {
            label: "Portada",
            icon: "layout",
            href: "/store-home",
            match: at("/store-home"),
          },
          {
            label: "Secciones",
            icon: "grid",
            href: "/store-sections",
            match: at("/store-sections"),
          },
          {
            label: "Dirección web",
            module: "subdomain",
            icon: "globe",
            href: "/store-subdomain",
            match: at("/store-subdomain"),
          },
        ),
        {
          label: "Compartir mi tienda",
          icon: "share",
          href: "/store-share",
          match: at("/store-share"),
        },
      ],
    },
    {
      title: "Catálogo",
      icon: "package" as const,
      items: [
        ...when(hasPermission(member, "products", "edit"), {
          label: "Importar catálogo",
          module: "catalog_import",
          icon: "upload",
          href: "/catalog-import",
          match: at("/catalog-import"),
        }),
        ...when(manager, {
          label: "Trae tu catálogo",
          icon: "send",
          href: "/catalog-request",
          match: at("/catalog-request"),
        }),
        ...when(manager, {
          label: "Solicitar categoría",
          icon: "folderPlus",
          href: "/category-requests",
          match: at("/category-requests"),
        }),
      ],
    },
    {
      title: "Equipo y cuenta",
      icon: "user" as const,
      items: [
        ...when(Boolean(member?.is_owner || member?.permissions?.members === "manage"), {
          label: "Equipo y permisos",
          icon: "shieldCheck",
          href: "/(tabs)/team",
          match: at("/team"),
        }),
        ...when(manager, {
          label: "Mi plan",
          icon: "badge",
          href: "/my-plan",
          match: at("/my-plan"),
        }),
        {
          label: "Notificaciones",
          icon: "bell",
          href: "/notifications",
          match: at("/notifications"),
        },
        {
          label: "Preferencias de avisos",
          icon: "bellRing",
          href: "/notification-preferences",
          match: at("/notification-preferences"),
        },
      ],
    },
  ].filter(({ items }) => items.length) as SectionGroup[];
}

/**
 * The administration of the whole marketplace. What is set up and looked after comes first, and
 * what waits for a decision has its own group (AG-243).
 */
export const ADMIN_SECTIONS: SectionGroup[] = [
  {
    title: "Tiendas y personas",
    icon: "store",
    items: [
      { label: "Resumen", icon: "chart", href: "/admin/resumen", match: at("/admin/resumen") },
      {
        label: "Tiendas",
        icon: "store",
        href: "/admin/tiendas",
        match: at(
          "/admin/tiendas",
          "/admin/tienda-info",
          "/admin/tienda-cobro",
          "/admin/tienda-perfil",
        ),
        pending: ["stores"],
      },
      {
        label: "Usuarios",
        icon: "users",
        href: "/admin/usuarios",
        match: at("/admin/usuarios"),
      },
      {
        label: "Pedidos",
        icon: "list",
        href: "/admin/pedidos",
        match: at("/admin/pedidos"),
        pending: ["payments"],
      },
      {
        label: "Productos",
        icon: "package",
        href: "/admin/productos",
        match: at("/admin/productos"),
      },
    ],
  },
  {
    title: "Catálogo y Tienda",
    icon: "tag",
    open: true,
    items: [
      {
        label: "Codificadores",
        icon: "tag",
        href: "/admin/codificadores",
        match: at("/admin/codificadores"),
      },
      {
        label: "Portada de la Tienda",
        icon: "layout",
        href: "/admin/portada",
        match: at("/admin/portada"),
      },
      { label: "Entregas", icon: "truck", href: "/admin/entregas", match: at("/admin/entregas") },
      { label: "Moneda", icon: "coins", href: "/admin/moneda", match: at("/admin/moneda") },
      {
        label: "Mantenimiento",
        icon: "settings",
        href: "/admin/mantenimiento",
        match: at("/admin/mantenimiento"),
      },
    ],
  },
  {
    title: "Por revisar",
    icon: "shieldCheck",
    items: [
      {
        label: "Productos en revisión",
        icon: "shieldCheck",
        href: "/admin/revision",
        match: at("/admin/revision"),
        pending: ["products"],
      },
      {
        label: "Solicitudes de categoría",
        icon: "folderPlus",
        href: "/admin/categorias",
        match: at("/admin/categorias"),
        pending: ["categories"],
      },
      {
        label: "Catálogos por preparar",
        icon: "boxes",
        href: "/admin/catalogos",
        match: at("/admin/catalogos"),
        pending: ["catalogs"],
      },
      {
        label: "Opiniones",
        icon: "star",
        href: "/admin/opiniones",
        match: at("/admin/opiniones"),
        pending: ["reviews"],
      },
    ],
  },
  {
    title: "Planes y avisos",
    icon: "badge",
    items: [
      {
        label: "Planes",
        icon: "badge",
        href: "/admin/planes",
        match: at("/admin/planes"),
        pending: ["plan_payments"],
      },
      {
        label: "Direcciones web",
        icon: "globe",
        href: "/admin/subdominios",
        match: at("/admin/subdominios"),
        pending: ["subdomains"],
      },
      {
        label: "Escribir a las tiendas",
        icon: "send",
        href: "/admin/aviso-tiendas",
        match: at("/admin/aviso-tiendas"),
      },
      { label: "Notificaciones", icon: "bell", href: "/admin/avisos", match: at("/admin/avisos") },
      {
        label: "Registro de cambios",
        icon: "history",
        href: "/admin/registro",
        match: at("/admin/registro"),
      },
    ],
  },
];
