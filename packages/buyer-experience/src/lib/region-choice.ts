type Region = {
  id: string;
  countries?: { iso_2?: string | null; id?: string | null }[] | null;
};

/** The saved region and country while they are still offered; otherwise the first ones. */
export function chooseRegion<T extends Region>(
  regions: T[],
  savedRegionId: string | null,
  savedCountryCode: string | null,
): { region: T; countryCode: string | null } | null {
  const region = regions.find(({ id }) => id === savedRegionId) ?? regions[0];
  if (!region) return null;
  const codes = (region.countries ?? []).map((country) => country.iso_2 || country.id || null);
  return {
    region,
    countryCode:
      savedCountryCode && codes.includes(savedCountryCode) ? savedCountryCode : (codes[0] ?? null),
  };
}

/** The regions of the last visit, to start without connection (AG-255). */
export function parseSavedRegions<T extends Region>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const saved = JSON.parse(raw) as T[];
    return Array.isArray(saved) ? saved.filter((region) => typeof region?.id === "string") : [];
  } catch {
    return [];
  }
}
