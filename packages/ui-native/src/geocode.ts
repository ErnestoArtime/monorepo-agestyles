import { Platform } from "react-native";
import type { MapPoint } from "./map-html";

/**
 * Turns a point of the map into a street and a municipality of La Habana (Nominatim reverse
 * geocoding, OpenStreetMap). Used when the buyer marks the point or uses their location, so the
 * address form is filled instead of left empty. Nominatim allows at most one request per second
 * and asks apps to identify themselves; both are respected here. Never throws.
 */
export type ReverseAddress = {
  /** «Calle 21 #352, Vedado»: what goes in the street field. */
  street: string;
  /** As OpenStreetMap names it («Plaza de la Revolución»); matched against our list by the app. */
  municipality: string | null;
};

let last = 0;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function reverseGeocode(point: MapPoint): Promise<ReverseAddress | null> {
  const gap = Date.now() - last;
  if (gap < 1100) await wait(1100 - gap);
  last = Date.now();
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=es&lat=${point.lat}&lon=${point.lng}`,
      {
        headers: {
          "Accept-Language": "es",
          // Browsers send their own identification; the apps say who they are, as asked.
          ...(Platform.OS === "web" ? {} : { "User-Agent": "AgeStyles/1.0 (hola@agestyles.com)" }),
        },
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { address?: Record<string, string> };
    const a = data.address ?? {};
    const road = a.road ?? a.pedestrian ?? a.footway ?? "";
    const number = a.house_number ? ` #${a.house_number}` : "";
    const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? "";
    const street = [road ? `${road}${number}` : "", area].filter(Boolean).join(", ");
    return {
      street,
      municipality: a.municipality ?? a.city_district ?? a.borough ?? a.county ?? null,
    };
  } catch {
    return null;
  }
}
