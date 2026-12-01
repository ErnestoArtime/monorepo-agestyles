/**
 * This stage of the marketplace only serves stores and deliveries in La Habana, so an address
 * asks for one of its municipalities instead of a country, a province or a postal code.
 */
export const HAVANA_PROVINCE = "La Habana";
export const HAVANA_COUNTRY_CODE = "cu";

export const HAVANA_MUNICIPALITIES = [
  "Arroyo Naranjo",
  "Boyeros",
  "Centro Habana",
  "Cerro",
  "Cotorro",
  "Diez de Octubre",
  "Guanabacoa",
  "Habana del Este",
  "La Habana Vieja",
  "La Lisa",
  "Marianao",
  "Playa",
  "Plaza de la Revolución",
  "Regla",
  "San Miguel del Padrón",
] as const;

export type HavanaMunicipality = (typeof HAVANA_MUNICIPALITIES)[number];

const plain = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLocaleLowerCase("es");

/** The municipality as listed, ignoring case and accents; `null` if it is not one of them. */
export function findMunicipality(value: string | null | undefined): HavanaMunicipality | null {
  const wanted = plain(value ?? "");
  return HAVANA_MUNICIPALITIES.find((name) => plain(name) === wanted) ?? null;
}
