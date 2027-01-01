import type { StoreClient } from "./transport";

/** A text, a photo or both for a type of size (AG-256); null is for the ones without their own. */
export type SizeGuide = { size_type: string | null; text: string | null; photo: string | null };

/** How a store that sells the product delivers, charges and measures. */
export type ProductPageStore = {
  seller_id: string;
  delivery: boolean;
  /** In USD, only when the store charges the same everywhere. */
  delivery_price: number | null;
  delivery_note: string | null;
  pickup: boolean;
  pickup_area: string | null;
  pickup_note?: string | null;
  pays: { cash: boolean; transfer: boolean };
  size_guides: SizeGuide[];
};
export type ProductPage = {
  /** Which colour each photo shows: `{ address: colour }`. */
  color_photos: Record<string, string>;
  measures: string | null;
  /** Absent from older API versions. */
  brand?: string | null;
  stores: ProductPageStore[];
};

/** Null when it cannot be read (or the API is from before AG-256): the page works without it. */
export const getProductPage = (
  client: StoreClient,
  productId: string,
): Promise<ProductPage | null> =>
  client
    .fetch<ProductPage>(`/store/agestyles/product-page/${encodeURIComponent(productId)}`)
    .catch(() => null);

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** The guide of an option such as «Talla de calzado»; nothing for a colour. */
export function guideFor(guides: SizeGuide[] | undefined, option: string | null | undefined) {
  if (!option || !/^talla/i.test(option.trim())) return null;
  return (
    guides?.find((guide) => guide.size_type && fold(guide.size_type) === fold(option)) ??
    guides?.find((guide) => !guide.size_type) ??
    null
  );
}

/** «Domicilio o recogida en Playa», or null while the store offers neither. */
export function receivingLine({ delivery, pickup, pickup_area }: ProductPageStore): string | null {
  const collect = pickup ? `ecogida${pickup_area ? ` en ${pickup_area}` : ""}` : null;
  if (delivery) return collect ? `Domicilio o r${collect}` : "A domicilio";
  return collect && `Solo r${collect}`;
}

export function payingLine({ pays: { cash, transfer } }: ProductPageStore): string {
  const how =
    cash === transfer ? "en efectivo o transferencia" : cash ? "en efectivo" : "por transferencia";
  return `Pagas al acordarlo con la tienda, ${how}.`;
}

/** The first photo of the chosen colour. */
export function colorPhotoIndex(
  images: string[],
  photos: Record<string, string> | undefined,
  chosen: string[],
): number {
  const wanted = new Set(chosen.map(fold));
  return images.findIndex((url) => photos?.[url] !== undefined && wanted.has(fold(photos[url]!)));
}
