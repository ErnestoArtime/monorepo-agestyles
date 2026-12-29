import { useGlobalSearchParams, usePathname } from "expo-router";
import { ADMIN_SECTIONS } from "../lib/sections";
import { BusinessHeader } from "./business-header";

/**
 * Bar of the administration's pages on phones. The sections are only in the menu: they were also
 * in a second list under the title, with other names (AG-210).
 */
export function AdminNav() {
  const pathname = usePathname();
  const { name, id } = useGlobalSearchParams<{ name?: string; id?: string }>();
  const paid = pathname === "/admin/tienda-cobro";
  const inStore = paid || pathname === "/admin/tienda-info";
  const inCatalog = pathname === "/admin/catalogos" && !!id;
  const section = ADMIN_SECTIONS.flatMap(({ items }) => items).find(({ match }) => match(pathname));
  const title = inStore
    ? name
      ? `${paid ? "Cómo le pagan" : "Información"} · ${name}`
      : paid
        ? "Cómo le pagan"
        : "Información de la tienda"
    : inCatalog && name
      ? `Catálogo · ${name}`
      : (section?.label ?? "Resumen");
  return <BusinessHeader zone="admin" title={title} back={inStore || inCatalog} />;
}
