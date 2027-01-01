import { findMunicipality, type HavanaMunicipality } from "@agestyles/api-client/havana";

/**
 * Addresses of La Habana, from a text or from a point of the map. The buyer gateway asks Ruta
 * Habana, which knows the cross streets («Calle 13 e/ Calle M y Calle L»). Shared by the delivery
 * address of Tienda and the store information of Negocio (AG-178).
 */
type Point = { lat: number; lng: number };
export type Place = Point & { label: string; area: string; street?: string; zone?: boolean };
type Client = {
  fetch<T>(
    path: string,
    init: { method: string; body: Record<string, unknown>; signal?: AbortSignal },
  ): Promise<T>;
};

export const placeMunicipality = (area?: string): HavanaMunicipality | null =>
  findMunicipality(area?.replace(/^La Habana del Este$/i, "Habana del Este"));

export const inHavana = ({ lat, lng }: Point) =>
  lat >= 22.9 && lat <= 23.25 && lng >= -82.65 && lng <= -82.0;

export async function lookupPlaces(
  client: Client,
  body: { query: string; area?: string; zonesOnly?: boolean } | { point: Point },
  signal?: AbortSignal,
): Promise<Place[]> {
  const data = await client.fetch<{ places: Place[] }>("/store/agestyles/delivery-location", {
    method: "POST",
    body,
    signal,
  });
  if (!Array.isArray(data.places)) throw new Error("Dirección no disponible");
  return data.places.filter(
    (place) =>
      (!("zonesOnly" in body && body.zonesOnly) || (place.zone === true && inHavana(place))) &&
      placeMunicipality(place.area) &&
      Number.isFinite(place.lat) &&
      Number.isFinite(place.lng),
  );
}

/**
 * What goes in each field: «Calle 13 · N.º 51 · Plaza de la Revolución» → «Calle 13 #51». The
 * street is empty when only the municipality is known.
 */
export function placeAddress(place: Pick<Place, "label" | "area">) {
  const area = placeMunicipality(place.area);
  const parts = place.label
    .split(" · ")
    .map((part) => part.trim())
    .filter((part) => part && !placeMunicipality(part));
  return {
    area,
    line: parts.join(" · ").replace(/ · N\.º\s*/, " #"),
  };
}
