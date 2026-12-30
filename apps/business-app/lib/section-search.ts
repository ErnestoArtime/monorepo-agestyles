import type { IconName } from "@agestyles/icons";

/** Something «Buscar en Negocio» can open: a section of the menu or a page without one. */
export type Findable = { label: string; icon: IconName; href: string };

/** Pages that are not in the groups of the menu. */
const PAGES: Findable[] = [
  { label: "Mi cuenta", icon: "userCircle", href: "/my-account" },
  { label: "Ajustes de la app", icon: "settings", href: "/settings" },
];

/** What people call it, when it is not its name (AG-257). */
const ALSO: Record<string, string> = {
  "/(tabs)": "inicio principal",
  "/(tabs)/orders": "ventas compras encargos vender",
  "/(tabs)/products": "articulos mercancia precios fotos",
  "/(tabs)/inventory": "existencias stock almacen cantidades unidades",
  "/(tabs)/team": "empleados trabajadores roles invitar personas usuarios administracion",
  "/store-reviews": "resenas valoraciones estrellas comentarios",
  "/store-customers": "compradores notas",
  "/movements": "entradas salidas historial ajustes",
  "/store-restock": "reponer avisame",
  "/analytics": "estadisticas informes ventas ganancias",
  "/commissions": "gestores vendedores retiros saldo",
  "/store-coupons": "descuentos promociones rebajas codigos",
  "/store-setup": "empezar configurar asistente",
  "/store-info":
    "horario horas whatsapp telefono movil direccion ubicacion mapa redes instagram facebook contacto correo",
  "/store-delivery": "domicilio envios mensajeria repartir recoger domicilios",
  "/store-payment":
    "tarjeta efectivo transferencia transfermovil enzona cobrar cobros cuenta banco mlc pagos",
  "/store-size-guides": "medidas centimetros numeros",
  "/store-closure": "cerrar cerrada descanso pausar abrir",
  "/store-currency": "dolar cup usd mlc cambio",
  "/store-profile": "foto imagen banner",
  "/store-template": "colores plantilla apariencia",
  "/store-home": "carrusel banner destacados",
  "/store-sections": "colecciones agrupar",
  "/store-subdomain": "dominio url enlace subdominio",
  "/store-share": "qr enlace link codigo",
  "/catalog-import": "excel csv subir",
  "/catalog-request": "lista preparar",
  "/category-requests": "categorias nueva",
  "/my-plan": "suscripcion limites tarifa pagar",
  "/notifications": "avisos mensajes",
  "/notification-preferences": "notificaciones alertas agotarse",
  "/my-account":
    "contrasena clave password nombre apellidos sesion dispositivos correo perfil salir",
  "/settings": "tema oscuro claro version actualizar",
};

const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
/** «cambiar la contraseña» is about the password. */
const EMPTY = new Set(
  "a al con cambiar como de del donde el en la las lo los mi mis para poner por que quiero te un una ver y".split(
    " ",
  ),
);

/** The sections of this person that answer to what they wrote, those named so first. */
export function findSections(sections: readonly Findable[], query: string): Findable[] {
  const typed = words(query);
  const asked = typed.filter((word) => !EMPTY.has(word));
  const terms = asked.length ? asked : typed;
  if (terms.join("").length < 2) return [];
  const all = (known: string[]) =>
    terms.every((term) => known.some((word) => word.startsWith(term)));
  const seen = new Set<string>();
  const found = [...sections, ...PAGES].flatMap((section) => {
    if (seen.has(section.href)) return [];
    seen.add(section.href);
    const name = words(section.label);
    if (all(name)) return [{ section, rank: 0 }];
    return all([...name, ...words(ALSO[section.href] ?? "")]) ? [{ section, rank: 1 }] : [];
  });
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 6)
    .map(({ section }) => section);
}
