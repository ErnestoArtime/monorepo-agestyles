/**
 * AG-80: finding stores by municipality of La Habana or by distance. Pure rules shared by the
 * API (which builds the public directory) and the apps (which filter and sort it), so both agree
 * on what «en Playa» and «a 2,3 km» mean.
 */
import { distanceKm, validPoint, type GeoPoint } from "@agestyles/domain/delivery";
import { findMunicipality, type HavanaMunicipality } from "@agestyles/domain/havana";
import type { SalesMode } from "@agestyles/domain/sales-mode";
import type { StoreClosure } from "@agestyles/domain/store-closure";

export type DirectoryStore = {
  id: string;
  handle: string | null;
  name: string;
  description: string | null;
  logo: string | null;
  banner: string | null;
  /** The municipality the store published as its address, when it is one of La Habana's. */
  municipality: HavanaMunicipality | null;
  /** Where the store marked itself on the map, when it did. */
  location: GeoPoint | null;
  pickup: boolean;
  delivery: boolean;
  /** `catalog_whatsapp`: the store shows its products but takes orders by WhatsApp (AG-80). */
  sales_mode: SalesMode;
  /** Set while the store is closed for now (AG-257); absent from an API of before. */
  closure?: StoreClosure | null;
  /** Public WhatsApp number, the same one its page shows. */
  whatsapp: string | null;
};

export type DirectoryEntry = DirectoryStore & {
  /** Kilometres from the buyer, only when both points are known. */
  distance_km: number | null;
};

/** The municipality a store belongs to: its «zona» first, then its «ciudad». */
export function storeMunicipality(address: {
  area?: string | null;
  city?: string | null;
}): HavanaMunicipality | null {
  return findMunicipality(address.area) ?? findMunicipality(address.city);
}

/** The map point when it is a valid one (the metadata is user-written). */
export function storeLocation(value: unknown): GeoPoint | null {
  return validPoint(value);
}

/** Distance in tenths of a kilometre, so the list reads «2,3 km» and never «2,3456 km». */
export function roundedDistance(from: GeoPoint, to: GeoPoint): number {
  return Math.round(distanceKm(from, to) * 10) / 10;
}

export type DirectoryFilter = {
  /** Only stores in this municipality. */
  municipality?: HavanaMunicipality | null;
  /** Only stores that deliver / that offer pickup. */
  delivery?: boolean;
  pickup?: boolean;
  /** Free text over name and description, ignoring case and accents. */
  query?: string;
  /** The buyer's position: adds `distance_km` and sorts the nearest first. */
  near?: GeoPoint | null;
};

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es");

/**
 * Filters and orders the directory. With a position the nearest store comes first and the
 * stores without a map point go last (alphabetical, like all ties); without one it is
 * alphabetical.
 */
export function searchDirectory(
  stores: readonly DirectoryStore[],
  filter: DirectoryFilter = {},
): DirectoryEntry[] {
  const wanted = filter.query ? plain(filter.query.trim()) : "";
  const entries = stores
    .filter((store) => !filter.municipality || store.municipality === filter.municipality)
    .filter((store) => !filter.delivery || store.delivery)
    .filter((store) => !filter.pickup || store.pickup)
    .filter(
      (store) => !wanted || plain(`${store.name} ${store.description ?? ""}`).includes(wanted),
    )
    .map<DirectoryEntry>((store) => ({
      ...store,
      distance_km:
        filter.near && store.location ? roundedDistance(filter.near, store.location) : null,
    }));
  return entries.sort((a, b) => {
    if (a.distance_km !== null && b.distance_km !== null && a.distance_km !== b.distance_km) {
      return a.distance_km - b.distance_km;
    }
    if (a.distance_km !== null && b.distance_km === null) return -1;
    if (a.distance_km === null && b.distance_km !== null) return 1;
    return a.name.localeCompare(b.name, "es");
  });
}

/** The municipalities that have at least one store, with how many, in alphabetical order. */
export function municipalityCounts(
  stores: readonly DirectoryStore[],
): { municipality: HavanaMunicipality; count: number }[] {
  const counts = new Map<HavanaMunicipality, number>();
  for (const store of stores) {
    if (store.municipality)
      counts.set(store.municipality, (counts.get(store.municipality) ?? 0) + 1);
  }
  return [...counts]
    .map(([municipality, count]) => ({ municipality, count }))
    .sort((a, b) => a.municipality.localeCompare(b.municipality, "es"));
}

/** «a 2,3 km», «a menos de 100 m» or null when the distance is unknown. */
export function distanceLabel(km: number | null): string | null {
  if (km === null) return null;
  if (km < 0.1) return "a menos de 100 m";
  return `a ${km.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}
