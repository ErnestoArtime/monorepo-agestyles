import { useIsFocused } from "@react-navigation/native";
import { useEffect } from "react";
import { Platform } from "react-native";

const web = Platform.OS === "web" && typeof document !== "undefined";
/** The name the app that mounts the store gives its pages. */
const SITE = web ? document.title : "";

const SECTIONS: [path: string, title: string][] = [
  ["/carrito", "Carrito"],
  ["/stores", "Tiendas"],
  ["/favorites", "Favoritos"],
  ["/account/orders", "Mis pedidos"],
  ["/account/login", "Iniciar sesión"],
  ["/account/register", "Crear cuenta"],
  ["/account/forgot-password", "Recuperar contraseña"],
  ["/account", "Mi cuenta"],
  ["/checkout", "Finalizar compra"],
  ["/notifications", "Avisos"],
  ["/notification-preferences", "Preferencias de avisos"],
  ["/reset-password", "Nueva contraseña"],
  ["/order-confirmation", "Detalle del pedido"],
  ["/marketplace-confirmation", "Pedido confirmado"],
];

export function setPageTitle(title: string | null) {
  if (web) document.title = title ? `${title} | ${SITE}` : SITE;
}

/** The browser tab of a fixed section. Lists and products put their own name: see below. */
export function useSectionTitle(path: string) {
  useEffect(() => {
    if (path === "/" || path.startsWith("/product/")) return;
    const section = SECTIONS.find(([start]) => path === start || path.startsWith(`${start}/`));
    setPageTitle(section?.[1] ?? null);
  }, [path]);
}

/** The browser tab of a page whose name depends on what it shows. */
export function usePageTitle(title: string | null) {
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) setPageTitle(title);
  }, [focused, title]);
}
