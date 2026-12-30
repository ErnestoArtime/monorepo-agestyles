import type { Fetcher, NotificationTarget } from "@agestyles/api-client/notifications";

type VendorRequest = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

/** Adapts the store-scoped `request` of the business session to the shared notification client. */
export function toFetcher(request: VendorRequest): Fetcher {
  return <T>(path: string, init?: { method?: "GET" | "POST" | "DELETE"; body?: unknown }) =>
    request<T>(path, init?.method ?? "GET", init?.body);
}

const ROUTES: Record<string, string> = {
  orders: "/(tabs)/orders",
  inventory: "/(tabs)/inventory",
  products: "/(tabs)/products",
  commissions: "/commissions",
  home: "/(tabs)",
  reviews: "/store-reviews",
  "category-requests": "/category-requests",
  "catalog-request": "/catalog-request",
  "store-subdomain": "/store-subdomain",
  "store-payment": "/store-payment",
  "admin-stores": "/admin/tiendas",
  "admin-subdomains": "/admin/subdominios",
  "store-application": "/alta-negocio",
  "admin-plans": "/admin/planes",
  plan: "/my-plan",
  "admin-review": "/admin/revision",
  "admin-orders": "/admin/pedidos",
  "admin-categories": "/admin/categorias",
  "admin-reviews": "/admin/opiniones",
  "admin-catalogs": "/admin/catalogos",
};

/** Screen a notification leads to, or null when the target is missing or unknown. */
export function routeForTarget(target: NotificationTarget): string | null {
  const route = target && ROUTES[target.screen];
  if (!route) return null;
  const id = target.params?.id;
  if (!id) return route;
  if (target.screen === "orders" || target.screen === "admin-orders")
    return `${route}?pedido=${encodeURIComponent(id)}`;
  if (target.screen === "admin-stores") return `${route}?tienda=${encodeURIComponent(id)}`;
  return target.screen === "admin-catalogs" ? `${route}?id=${encodeURIComponent(id)}` : route;
}
