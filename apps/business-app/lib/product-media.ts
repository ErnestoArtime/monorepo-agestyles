export type ProductPhoto = { id?: string; url: string };
export type ProductMediaUpdate = { images?: ProductPhoto[]; thumbnail?: string | null };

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

export function variantSummary(
  variants: readonly { title?: string | null; sku?: string | null }[] = [],
) {
  if (!variants.length) return "Sin variantes";
  const labels = variants.slice(0, 4).map(({ title, sku }) => {
    const name = title?.trim();
    return name && !/^default( variant)?$/i.test(name) ? name : sku?.trim() || "Única";
  });
  return labels.join(" · ") + (variants.length > 4 ? " · +" + (variants.length - 4) : "");
}
