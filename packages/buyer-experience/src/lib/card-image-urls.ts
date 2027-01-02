import { mediaVariant } from "@agestyles/api-client/media";

/** Keep the cover first and limit card work to the first 12 distinct display URLs. */
export function cardImageUrls(
  thumbnail: string | null | undefined,
  images: ReadonlyArray<{ url?: string | null }> | null | undefined,
): string[] {
  const urls = new Set<string>();
  const add = (url: string | null | undefined) => {
    const display = mediaVariant(url?.trim(), 400);
    if (display) urls.add(display);
  };
  add(thumbnail);
  for (const image of images ?? []) {
    if (urls.size >= 12) break;
    add(image.url);
  }
  return [...urls];
}
