import type { HttpTypes } from "@medusajs/types";
import type { StoreOffer } from "@agestyles/api-client/store";
import type { SearchHelp } from "./catalog";
import { lowestOfferPrices, productPrice } from "./catalog-format";

/** What a product card needs. The API's product is ten times bigger and used to travel whole. */
export type ListingProduct = {
  id: string;
  title: string;
  handle: string;
  photos: string[];
  category: string | null;
  price: { amount: number; currency: string } | null;
};

const MAX_PHOTOS = 12;

export function toListing(
  products: HttpTypes.StoreProduct[],
  offers: StoreOffer[],
  currency?: string,
): ListingProduct[] {
  const best = lowestOfferPrices(offers, currency);
  return products.map((product) => ({
    id: product.id,
    title: product.title,
    handle: product.handle || product.id,
    photos: [
      ...new Set(
        [product.thumbnail, ...(product.images ?? []).map((image) => image.url)].filter(
          (url): url is string => Boolean(url),
        ),
      ),
    ].slice(0, MAX_PHOTOS),
    category: product.categories?.[0]?.name ?? null,
    price: best[product.id] ?? productPrice(product) ?? null,
  }));
}

export type ListingSearch = Omit<SearchHelp, "featured"> & { featured?: ListingProduct[] };

export function toListingSearch(
  search: SearchHelp | undefined,
  offers: StoreOffer[],
  currency?: string,
): ListingSearch | undefined {
  return search && { ...search, featured: toListing(search.featured ?? [], offers, currency) };
}

/** Categories without the list of their products, which only serves to hide the empty ones. */
export const toChips = (categories: { id: string; name: string; handle: string }[]) =>
  categories.map(({ id, name, handle }) => ({ id, name, handle }));
