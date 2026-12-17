export type ProductPhoto = { url: string };
export type ProductMediaUpdate = { images?: ProductPhoto[]; thumbnail?: string | null };

export function uniqueProductPhotos(photos: readonly ProductPhoto[]): ProductPhoto[] {
  return [...new Set(photos.map(({ url }) => url).filter(Boolean))].map((url) => ({ url }));
}

/** The cover is a separate Medusa field and may not exist in images on older products. */
export function productPhotos(images: readonly ProductPhoto[], cover: string | null) {
  return uniqueProductPhotos(cover ? [{ url: cover }, ...images] : images);
}

/** Mercur compares image relations by URL set, but lets the thumbnail change independently. */
export function productMediaUpdate(
  original: readonly ProductPhoto[],
  originalCover: string | null,
  next: readonly ProductPhoto[],
): ProductMediaUpdate {
  const previous = productPhotos(original, originalCover);
  const saved = uniqueProductPhotos(original);
  const images = uniqueProductPhotos(next);
  const nextUrls = new Set(images.map(({ url }) => url));
  const update: ProductMediaUpdate = {};
  const nextCover = images[0]?.url ?? null;
  const coverChanged = nextCover !== (originalCover || previous[0]?.url || null);
  if (coverChanged) update.thumbnail = nextCover;
  const comparison = coverChanged ? saved : previous;
  if (comparison.length !== images.length || comparison.some(({ url }) => !nextUrls.has(url))) {
    update.images = images;
  }
  return update;
}
