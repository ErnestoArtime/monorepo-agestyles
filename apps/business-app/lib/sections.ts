import type { ModuleKey } from "@agestyles/api-client/plans";
import type { IconName } from "@agestyles/icons";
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
  /** Module of the store's plan it belongs to (AG-82); not listed when it is not included. */
  module?: ModuleKey;
};
export type SectionGroup = { title: string; icon: IconName; items: AppSection[] };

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
          match: at("/orders", "/agent-sale", "/pending-sales"),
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
      icon: "chart" as const,
      items: [
        ...when(orders, {
          label: "Clientes",
          icon: "user",
          href: "/store-customers",
          match: at("/store-customers", "/store-customer"),
        }),
        ...when(inventory, {
          label: "Movimientos",
          icon: "refresh",
          href: "/movements",
          match: at("/movements"),
        }),
        ...when(products, {
          label: "Agotados y reposición",
          icon: "boxes",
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
          icon: "userCircle",
          href: "/commissions",
          match: at("/commissions"),
        }),
        ...when(manager, {
          label: "Cupones",
          module: "coupons",
          icon: "tag",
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
        ...when(Boolean(member?.is_owner), {
          label: "Primeros pasos",
          icon: "check",
          href: "/store-setup",
          match: at("/store-setup"),
        }),
        {
          label: "Información de la tienda",
          icon: "mapPin",
          href: "/store-info",
          match: at("/store-info"),
        },
        {
          label: "Entrega a domicilio",
          icon: "truck",
          href: "/store-delivery",
          match: at("/store-delivery"),
        },
        {
          label: "Moneda y tasa",
          icon: "creditCard",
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
            label: "Logo y descripción",
            icon: "store",
            href: "/store-profile",
            match: at("/store-profile"),
          },
          {
            label: "Diseño",
            module: "store_design",
            icon: "monitor",
            href: "/store-template",
            match: at("/store-template"),
          },
          {
            label: "Portada",
            icon: "eye",
            href: "/store-home",
            match: at("/store-home"),
          },
          {
            label: "Secciones",
            icon: "sliders",
            href: "/store-sections",
            match: at("/store-sections"),
          },
          {
            label: "Dirección web",
            module: "subdomain",
            icon: "code",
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
          icon: "arrowUpRight",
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
          icon: "plus",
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
          icon: "heart",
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
          icon: "phone",
          href: "/notification-preferences",
          match: at("/notification-preferences"),
        },
      ],
    },
  ].filter(({ items }) => items.length) as SectionGroup[];
}

/** The administration of the whole marketplace, in the order it is used. */
export const ADMIN_SECTIONS: SectionGroup[] = [
  {
    title: "Operación",
    icon: "chart",
    items: [
      { label: "Resumen", icon: "chart", href: "/admin/resumen", match: at("/admin/resumen") },
      { label: "Pedidos", icon: "list", href: "/admin/pedidos", match: at("/admin/pedidos") },
      {
        label: "Productos en revisión",
        icon: "shieldCheck",
        href: "/admin/revision",
        match: at("/admin/revision"),
      },
      {
        label: "Solicitudes de categoría",
        icon: "plus",
        href: "/admin/categorias",
        match: at("/admin/categorias"),
      },
      {
        label: "Opiniones",
        icon: "star",
        href: "/admin/opiniones",
        match: at("/admin/opiniones"),
      },
      {
        label: "Catálogos por preparar",
        icon: "boxes",
        href: "/admin/catalogos",
        match: at("/admin/catalogos"),
      },
      { label: "Notificaciones", icon: "bell", href: "/admin/avisos", match: at("/admin/avisos") },
    ],
  },
  {
    title: "Tiendas y personas",
    icon: "store",
    items: [
      {
        label: "Tiendas",
        icon: "store",
        href: "/admin/tiendas",
        match: at("/admin/tiendas", "/admin/tienda-info"),
      },
      {
        label: "Usuarios",
        icon: "userCircle",
        href: "/admin/usuarios",
        match: at("/admin/usuarios"),
      },
      { label: "Planes", icon: "heart", href: "/admin/planes", match: at("/admin/planes") },
      {
        label: "Direcciones web",
        icon: "code",
        href: "/admin/subdominios",
        match: at("/admin/subdominios"),
      },
    ],
  },
  {
    title: "Catálogo y Tienda",
    icon: "tag",
    items: [
      {
        label: "Codificadores",
        icon: "tag",
        href: "/admin/codificadores",
        match: at("/admin/codificadores"),
      },
      {
        label: "Portada de la Tienda",
        icon: "eye",
        href: "/admin/portada",
        match: at("/admin/portada"),
      },
      { label: "Entregas", icon: "truck", href: "/admin/entregas", match: at("/admin/entregas") },
      { label: "Moneda", icon: "creditCard", href: "/admin/moneda", match: at("/admin/moneda") },
      {
        label: "Mantenimiento",
        icon: "settings",
        href: "/admin/mantenimiento",
        match: at("/admin/mantenimiento"),
      },
    ],
  },
];
