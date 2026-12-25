"use client";

import Image, { type ImageProps } from "next/image";
import { canResize, photoUrl } from "@/lib/photo";

const loader = ({ src, width }: { src: string; width: number }) => photoUrl(src, width);

/** A product or store photo in the size the screen needs, instead of the original (AG-159). */
export function Photo({
  src,
  alt,
  ...props
}: Omit<ImageProps, "src" | "loader"> & { src: string }) {
  return canResize(src) ? (
    <Image {...props} src={src} alt={alt} loader={loader} />
  ) : (
    <Image {...props} src={src} alt={alt} unoptimized />
  );
}
