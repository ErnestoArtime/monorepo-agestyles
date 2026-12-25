import { mediaVariant } from "@agestyles/api-client/media";
import { LEGACY_PHOTO_HOST } from "./photo-sizes.ts";

const isOwnMedia = (src: string) => mediaVariant(src, 400) !== src;
const isLegacyPhoto = (src: string) => src.startsWith(`https://${LEGACY_PHOTO_HOST}/`);

/** Whether a smaller copy of this photo can be served; otherwise it is shown as it is. */
export const canResize = (src: string) => isOwnMedia(src) || isLegacyPhoto(src);

/**
 * Address of a photo at a width (AG-159). Own media uses the copies made on upload, which
 * Cloudflare keeps; the previous catalog's photos are reduced by Next.js.
 */
export function photoUrl(src: string, width: number): string {
  if (isOwnMedia(src)) return mediaVariant(src, width <= 400 ? 400 : width <= 800 ? 800 : 1600)!;
  if (isLegacyPhoto(src)) return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`;
  return src;
}
