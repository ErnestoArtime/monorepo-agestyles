export type ProductPhoto = { id?: string; url: string };
export type ProductMediaUpdate = {
  images?: ProductPhoto[];
  thumbnail?: string | null;
  /** Which colour each photo shows, by its address. */
  photo_colors?: Record<string, string>;
};

export function uniqueProductPhotos(photos: readonly ProductPhoto[]): ProductPhoto[] {
  const byUrl = new Map<string, ProductPhoto>();
  for (const photo of photos) {
    const { id, url } = photo;
    if (!url) continue;
    const existing = byUrl.get(url);
    if (!existing || (!existing.id && id)) byUrl.set(url, id ? { id, url } : { url });
  }
  return [...byUrl.values()];
}

/** The cover is a separate Medusa field and may not exist in images on older products. */
export function productPhotos(images: readonly ProductPhoto[], cover: string | null) {
  return uniqueProductPhotos(cover ? [{ url: cover }, ...images] : images);
}

const order = (photos: readonly ProductPhoto[]) => JSON.stringify(photos.map(({ url }) => url));

/** The photos go whole and in their order, which is the one buyers see (AG-249). */
export function productMediaUpdate(
  original: readonly ProductPhoto[],
  originalCover: string | null,
  next: readonly ProductPhoto[],
): ProductMediaUpdate {
  const previous = productPhotos(original, originalCover);
  const images = uniqueProductPhotos(next);
  if (order(images) === order(previous)) return {};
  const cover = images[0]?.url ?? null;
  return {
    ...(cover !== (originalCover || previous[0]?.url || null) ? { thumbnail: cover } : {}),
    ...(order(images) !== order(uniqueProductPhotos(original)) ? { images } : {}),
  };
}

/** The photo one place before (-1) or after (1); the first one is the cover. */
export function movePhoto(photos: readonly ProductPhoto[], url: string, step: -1 | 1) {
  const from = photos.findIndex((photo) => photo.url === url);
  const to = from + step;
  if (from < 0 || to < 0 || to >= photos.length) return [...photos];
  const next = [...photos];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Move across several slots through the same ordering rule as the accessible buttons. */
export function movePhotoTo(photos: readonly ProductPhoto[], url: string, target: number) {
  const from = photos.findIndex((photo) => photo.url === url);
  if (from < 0 || !Number.isInteger(target) || target < 0 || target >= photos.length)
    return [...photos];
  const step = target < from ? -1 : 1;
  let next = [...photos];
  for (let index = from; index !== target; index += step) next = movePhoto(next, url, step);
  return next;
}

/** The colour of each photo that is still there; undefined when none changed. */
export function photoColorsUpdate(
  original: Record<string, string>,
  next: Record<string, string>,
  photos: readonly ProductPhoto[],
) {
  const kept = Object.fromEntries(
    photos.flatMap(({ url }) => (next[url] ? [[url, next[url]]] : [])),
  );
  const same =
    Object.keys(kept).length === Object.keys(original).length &&
    Object.entries(kept).every(([url, color]) => original[url] === color);
  return same ? undefined : kept;
}

export const VARIANT_PREVIEW = 4;

export function variantSummary(
  variants: readonly { id?: string; title?: string | null; sku?: string | null }[] = [],
  stock?: ReadonlyMap<string, number>,
  expanded = false,
) {
  if (!variants.length) return "Sin variantes";
  const shown = expanded ? variants : variants.slice(0, VARIANT_PREVIEW);
  const labels = shown.map(({ id, title, sku }) => {
    const name = title?.trim();
    const label = name && !/^default( variant)?$/i.test(name) ? name : sku?.trim() || "Única";
    if (!stock || !id) return label;
    return label + "\u00a0×\u00a0" + (stock.get(id) ?? "—");
  });
  const more = variants.length - shown.length;
  return labels.join(" · ") + (more ? " · +" + more : "");
}

/** A processed image has its own identity, but the same position and colour as the source. */
export function replaceProcessedPhoto(
  photos: readonly ProductPhoto[],
  colors: Record<string, string>,
  original: string | null,
  url: string,
) {
  if (!url || photos.some((photo) => photo.url === url)) return null;
  if (!original) return photos.length ? null : { photos: [{ url }], colors };
  if (!photos.some((photo) => photo.url === original)) return null;
  const next = { ...colors };
  if (next[original]) next[url] = next[original];
  delete next[original];
  return {
    photos: photos.map((photo) => (photo.url === original ? { url } : photo)),
    colors: next,
  };
}
