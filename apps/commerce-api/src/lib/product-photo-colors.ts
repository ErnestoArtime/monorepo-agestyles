/** Which colour each photo shows (AG-249): `{ address: colour }`, public like the photos. */
const KEY = "agestyles_color_photos";
type Metadata = Record<string, unknown> | null | undefined;

export function colorPhotos(metadata: Metadata): Record<string, string> {
  const saved = metadata?.[KEY];
  return saved && typeof saved === "object" && !Array.isArray(saved)
    ? Object.fromEntries(
        Object.entries(saved).filter((entry): entry is [string, string] => !!entry[1]),
      )
    : {};
}

const sorted = (value: Record<string, string>) =>
  JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));

/** What to merge in the metadata; empty when nothing changes. Medusa removes an empty key. */
export function colorPhotosChange(metadata: Metadata, next?: Record<string, string>) {
  if (!next || sorted(next) === sorted(colorPhotos(metadata))) return {};
  return { [KEY]: Object.keys(next).length ? next : "" };
}
