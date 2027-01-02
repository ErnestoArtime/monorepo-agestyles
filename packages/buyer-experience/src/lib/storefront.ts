import type { HttpTypes } from "@medusajs/types";
import type { Rating } from "@agestyles/api-client/reviews";
import { sdk } from "../config";

/** Card of the server-paginated catalog (AG-34), see commerce-api lib/storefront-catalog. */
export type CatalogCard = {
  id: string;
  title: string;
  handle: string | null;
  thumbnail: string | null;
  images?: string[];
  created_at: string | null;
  price: number | null;
  currency_code: string | null;
  /** Some variant or store costs more: the card says «desde». */
  price_from?: boolean;
  /** The offer that price belongs to: its store may have its own rate or a fixed CUP price. */
  price_offer?: { id: string; seller_id: string } | null;
  /** What the price was before its sale, and until when it lasts (AG-225). */
  sale?: { before: number; ends_at: string; hide_end?: true };
  catalog_only?: boolean;
  store_closed?: boolean;
  categories: { id: string; name: string }[];
  colors: string[];
  sizes?: string[];
  brand?: string | null;
  sellers: { id: string; name: string }[];
  /** Optional for previously cached catalog responses. */
  available_variant_labels?: string[];
  variants_count: number;
  offers_count: number;
  direct_offer_id: string | null;
  /** Average of its reviews (AG-224); absent when it has none. */
  rating?: Rating;
  /** Sold out, but kept on show with «Avísame cuando vuelva» (AG-164). */
  sold_out?: boolean;
};
export type CatalogPage = {
  outfit?: CatalogCard[];
  search?: {
    featured?: CatalogCard[];
    original: string;
    corrected?: string;
    alternatives: { id: string; name: string }[];
  };
  products: CatalogCard[];
  count: number;
  offset: number;
  limit: number;
  facets: {
    categories: { id: string; name: string }[];
    colors: string[];
    max_price: number;
    /** Some product of the list is on sale (AG-225); absent from older API versions. */
    on_sale?: boolean;
    /** Codificadores (AG-43); absent from older API versions. */
    sizes?: string[];
    brands?: string[];
    /** Filterable characteristics of the category's family (AG-124); absent from older APIs. */
    specifications?: SpecificationFacet[];
  };
};
export type SpecificationFacet = {
  key: string;
  type: "select" | "number" | "boolean";
  unit_symbol?: string;
  values: { value: string; count: number }[];
};
export type HomeBanner = {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string;
  cta: string | null;
  link: {
    kind: "none" | "category" | "product" | "seller" | "url";
    value: string | null;
    label: string | null;
  };
};

export type CatalogParams = {
  outfitFor?: string;
  regionId: string;
  q?: string;
  literal?: boolean;
  categoryIds?: string[];
  sellerId?: string;
  /** A store's own section (only with `sellerId`). */
  section?: string;
  /** Products of a shared selection, separated by commas (AG-227). */
  productIds?: string;
  /** With `productIds`: also those that are sold out now, marked as such (AG-360). */
  soldOut?: boolean;
  minPrice?: number;
  maxPrice?: number;
  color?: string | null;
  size?: string | null;
  brand?: string | null;
  onSale?: boolean;
  /** Chosen characteristics, e.g. `{ Material: "Cuero" }` (AG-124). */
  specs?: Record<string, string>;
  sort?: string;
  offset?: number;
  limit?: number;
};

export function fetchCatalog(params: CatalogParams) {
  return sdk.client.fetch<CatalogPage>("/store/agestyles/catalog", {
    query: {
      region_id: params.regionId,
      ...(params.q ? { q: params.q } : {}),
      ...(params.literal ? { literal: "1" } : {}),
      ...(params.categoryIds?.length ? { category_ids: params.categoryIds.join(",") } : {}),
      ...(params.sellerId ? { seller_id: params.sellerId } : {}),
      ...(params.sellerId && params.outfitFor ? { outfit_for: params.outfitFor } : {}),
      ...(params.sellerId && params.section ? { section: params.section } : {}),
      ...(params.productIds ? { product_ids: params.productIds } : {}),
      ...(params.productIds && params.soldOut ? { sold_out: "1" } : {}),
      ...(params.minPrice !== undefined ? { min_price: String(params.minPrice) } : {}),
      ...(params.maxPrice !== undefined ? { max_price: String(params.maxPrice) } : {}),
      ...(params.color ? { color: params.color } : {}),
      ...(params.size ? { size: params.size } : {}),
      ...(params.brand ? { brand: params.brand } : {}),
      ...(params.onSale ? { on_sale: "1" } : {}),
      ...(params.specs && Object.keys(params.specs).length
        ? { specs: JSON.stringify(params.specs) }
        : {}),
      sort: params.sort ?? "featured",
      offset: params.offset ?? 0,
      limit: params.limit ?? 24,
    },
  });
}

/** The marketplace home, or with `sellerId` that store's own page (its banners and products). */
export function fetchHome(regionId: string, sellerId?: string | null) {
  return sdk.client.fetch<{
    banners: HomeBanner[];
    featured: CatalogCard[];
    /** A store's own sections with products available now. */
    sections?: { id: string; name: string }[];
  }>("/store/agestyles/home", {
    query: { region_id: regionId, ...(sellerId ? { seller_id: sellerId } : {}) },
  });
}

/** The product cards render Store API products; a catalog card carries what they need. */
/** «Tienda X», or the number of stores when several sell the product; null when unknown. */
export function storeLabel(sellers: { name: string }[] | undefined): string | null {
  if (!sellers?.length) return null;
  return sellers.length === 1 ? sellers[0].name : `${sellers.length} tiendas`;
}

/** `showStore` is false inside a store's own page, where its name would repeat on every card. */
export function cardAsProduct(card: CatalogCard, showStore = true): HttpTypes.StoreProduct {
  return {
    id: card.id,
    title: card.title,
    handle: card.handle,
    thumbnail: card.thumbnail,
    images: card.images?.map((url) => ({ url })),
    created_at: card.created_at,
    categories: card.categories,
    // Shown under the title in the grids, so a product always says whose it is.
    metadata: {
      store_label: showStore ? storeLabel(card.sellers) : null,
      available_variant_labels: card.available_variant_labels ?? [],
      ...(card.sold_out ? { sold_out: true } : {}),
      ...(card.rating ? { rating: card.rating } : {}),
      ...(card.price_from ? { price_from: true } : {}),
      ...(card.price_offer ? { price_offer: card.price_offer } : {}),
      ...(card.sale ? { sale: card.sale } : {}),
      ...(card.catalog_only ? { catalog_only: true } : {}),
      ...(card.store_closed ? { store_closed: true } : {}),
    },
    variants: [
      { calculated_price: { calculated_amount: card.price, currency_code: card.currency_code } },
    ],
  } as unknown as HttpTypes.StoreProduct;
}
