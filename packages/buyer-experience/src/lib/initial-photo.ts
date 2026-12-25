import { mediaVariant } from "@agestyles/api-client/media";

/** Compare the same public image at its card size; don't confuse different products' photos. */
export function initialPhotoIndex(images: string[], photo?: string): number {
  if (!photo) return 0;
  return Math.max(
    0,
    images.findIndex((image) => image === photo || mediaVariant(image, 400) === photo),
  );
}
