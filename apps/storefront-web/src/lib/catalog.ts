import Medusa from "@medusajs/js-sdk";
import type { HttpTypes } from "@medusajs/types";
import { listStoreOffers, listStoreProducts } from "@agestyles/api-client/store";
import type { SpecificationFacet } from "./catalog-specs";
import {
  compareStoreProducts,
  type CatalogComparisonResponse,
} from "@agestyles/api-client/catalog-comparison";
import { getCupExchangeRate } from "@agestyles/api-client/exchange-rate";
import { getPublicStorePage } from "@agestyles/api-client/store-info";
import {
  CUSTOM_PLAN_IDS,
  INITIAL_PLANS,
  REFERRAL_REWARD_MONTHS,
  TRIAL_DAYS,
  TRIAL_PLAN_ID,
  getPublicPlans,
  planCharge,
  type PublicPlans,
} from "@agestyles/api-client/plans";
import { toQuickViewOffers, type QuickViewData } from "./quick-view-model";
import { cached } from "./timed-cache";

const backendUrl = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_URL;
const publishableKey =
  process.env.MEDUSA_PUBLISHABLE_API_KEY || process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;

const sdk = backendUrl ? new Medusa({ baseUrl: backendUrl, publishableKey }) : undefined;

export type PublicStoreSeller = {
  id: string;
  handle: string;
  name: string;
  description?: string | null;
  logo?: string | null;
  banner?: string | null;
};

export type PublicStoreOffer = {
  id: string;
  seller_id: string;
  product_id: string;
  variant_id: string;
  seller?: { id: string; name: string; handle?: string };
  product_variant?: { id: string; title: string; sku?: string | null };
  prices?: { currency_code: string; amount: number }[];
};

type StoreSellerPage = {
  sellers: PublicStoreSeller[];
  count: number;
  limit: number;
  offset: number;
};
type StoreOfferPage = { offers: PublicStoreOffer[]; count: number; limit: number; offset: number };
export type PublicProductCategory = {
  id: string;
  name: string;
  handle: string;
  rank?: number;
  parent_category_id?: string | null;
  products?: { id: string }[];
};
type StoreCategoryPage = {
  product_categories: PublicProductCategory[];
  count: number;
  limit: number;
  offset: number;
};
const pageSize = 100;

const MINUTE = 60_000;
/** Regions, categories and the exchange rate: they change rarely. */
const SLOW_DATA = { freshMs: 5 * MINUTE, maxAgeMs: 15 * MINUTE };
/** Lists of products and stores, which other pages already kept for five minutes. */
const LISTINGS = { freshMs: MINUTE, maxAgeMs: 10 * MINUTE };
/** Price and stock of one product: as long as the quick view's own answer. */
const PRODUCT = { freshMs: 20_000, maxAgeMs: MINUTE };

/** The region the public prices come from. */
const getRegion = () =>
  cached("region", async () => (await sdk!.store.region.list()).regions[0], SLOW_DATA);
const getCategoryPage = () =>
  cached(
    "categories",
    () =>
      sdk!.client.fetch<StoreCategoryPage>("/store/product-categories", {
        query: { limit: pageSize, fields: "id,name,handle,rank,parent_category_id,products.id" },
      }),
    SLOW_DATA,
  );

async function listPublicSellers(): Promise<PublicStoreSeller[]> {
  if (!sdk) return [];
  const sellers: PublicStoreSeller[] = [];
  let offset = 0;
  let count = 0;
  do {
    const page = await sdk.client.fetch<StoreSellerPage>("/store/sellers", {
      query: {
        fields: "id,handle,name,description,logo,banner",
        limit: pageSize,
        offset,
      },
    });
    if (!page.sellers.length) break;
    sellers.push(...page.sellers);
    count = page.count;
    offset += page.sellers.length;
  } while (offset < count);
  return sellers;
}

async function listPublicOffers(
  filters: { sellerId?: string; productId?: string; regionId?: string } = {},
) {
  if (!sdk) return [];
  const offers: PublicStoreOffer[] = [];
  let offset = 0;
  let count = 0;
  do {
    const page = await sdk.client.fetch<StoreOfferPage>("/store/offers", {
      query: {
        ...(filters.sellerId ? { seller_id: filters.sellerId } : {}),
        ...(filters.productId ? { product_id: filters.productId } : {}),
        ...(filters.regionId ? { region_id: filters.regionId } : {}),
        fields: "*seller",
        limit: pageSize,
        offset,
      },
    });
    if (!page.offers.length) break;
    offers.push(...page.offers);
    count = page.count;
    offset += page.offers.length;
  } while (offset < count);
  return offers;
}

export async function getSellerDirectory() {
  if (!sdk) return [];
  try {
    return await cached("directory", loadSellerDirectory, LISTINGS);
  } catch {
    return [];
  }
}

async function loadSellerDirectory() {
  const [sellers, offers] = await Promise.all([listPublicSellers(), listPublicOffers()]);
  const catalogBySeller = new Map<string, Set<string>>();
  const offersBySeller = new Map<string, number>();
  for (const offer of offers) {
    const products = catalogBySeller.get(offer.seller_id) ?? new Set<string>();
    products.add(offer.product_id);
    catalogBySeller.set(offer.seller_id, products);
    offersBySeller.set(offer.seller_id, (offersBySeller.get(offer.seller_id) ?? 0) + 1);
  }
  return sellers.map((seller) => ({
    ...seller,
    productCount: catalogBySeller.get(seller.id)?.size ?? 0,
    offerCount: offersBySeller.get(seller.id) ?? 0,
  }));
}

export async function getSellerByHandle(handle: string) {
  const sellers = await cached("sellers", listPublicSellers, LISTINGS);
  return sellers.find((seller) => seller.handle === handle);
}

export const getSellerCatalog = (handle: string) =>
  cached(`store:${handle}`, () => loadSellerCatalog(handle), LISTINGS);

async function loadSellerCatalog(handle: string) {
  if (!sdk) return undefined;
  try {
    const seller = await getSellerByHandle(handle);
    if (!seller) return undefined;
    const region = await getRegion();
    if (!region) return undefined;

    const offers = await listPublicOffers({ sellerId: seller.id, regionId: region.id });
    const productIds = [...new Set(offers.map(({ product_id }) => product_id))];
    const products: HttpTypes.StoreProduct[] = [];
    for (let index = 0; index < productIds.length; index += pageSize) {
      const ids = productIds.slice(index, index + pageSize);
      const page = await sdk.client.fetch<{ products: HttpTypes.StoreProduct[] }>(
        "/store/products",
        {
          query: {
            id: ids,
            region_id: region.id,
            limit: ids.length,
            fields: "*variants.calculated_price,+variants.inventory_quantity,+images.url",
          },
        },
      );
      products.push(...page.products);
    }
    return { seller, products, offers, currency: region.currency_code };
  } catch {
    return undefined;
  }
}

export type SearchHelp<Product = HttpTypes.StoreProduct> = {
  featured?: Product[];
  original: string;
  corrected?: string;
  alternatives: { id: string; name: string }[];
};
/** Searches and filters always ask the API; the plain lists of the catalog are kept briefly. */
export function getCatalog(
  query?: string,
  categoryHandle?: string,
  page = 1,
  specs: Record<string, string> = {},
  literal = false,
) {
  const load = () => loadCatalog(query, categoryHandle, page, specs, literal);
  if (query || Object.keys(specs).length) return load();
  return cached(`catalog:${categoryHandle ?? ""}:${page}`, load, {
    ...LISTINGS,
    keep: (result) => !result.error,
  });
}

/** Legacy storefront Novedades: the server ranks the entire public index before the first page. */
export function getNewestCatalog() {
  return cached("catalog:newest", () => loadCatalog(undefined, undefined, 1, {}, false, true), {
    ...LISTINGS,
    keep: (result) => !result.error,
  });
}

async function loadCatalog(
  query?: string,
  categoryHandle?: string,
  page = 1,
  specs: Record<string, string> = {},
  literal = false,
  newest = false,
) {
  const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const limit = 48;
  const emptyPagination = {
    search: undefined as SearchHelp | undefined,
    page: safePage,
    totalProducts: 0,
    totalPages: 1,
  };
  if (!sdk)
    return {
      products: [] as HttpTypes.StoreProduct[],
      offers: [],
      categories: [],
      selectedCategory: undefined,
      specifications: [] as SpecificationFacet[],
      ...emptyPagination,
      error: "La tienda se está preparando.",
    };

  try {
    const [region, categoryPage] = await Promise.all([getRegion(), getCategoryPage()]);
    if (!region)
      return {
        products: [] as HttpTypes.StoreProduct[],
        offers: [],
        categories: [],
        selectedCategory: undefined,
        specifications: [] as SpecificationFacet[],
        ...emptyPagination,
        error: "No hay una región de compra disponible.",
      };

    const categories = categoryPage.product_categories
      .filter((category) => (category.products?.length ?? 0) > 0)
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    const selectedCategory = categoryHandle
      ? categoryPage.product_categories.find((category) => category.handle === categoryHandle)
      : undefined;
    // Characteristics of the category's family (AG-124). With a filter chosen, the
    // AgeStyles catalog resolves which products match and this page shows those.
    const filtering = Boolean(selectedCategory && Object.keys(specs).length);
    let specifications: SpecificationFacet[] = [];
    let matching: { ids: string[]; count: number } | null = null;
    // Keep Medusa's native matches (including descriptions). Only recover an empty search.
    const initial =
      !filtering && !newest
        ? await sdk.store.product.list({
            region_id: region.id,
            limit,
            offset: (safePage - 1) * limit,
            ...(query ? { q: query } : {}),
            ...(selectedCategory ? { category_id: selectedCategory.id } : {}),
            fields: "*variants.calculated_price,+variants.inventory_quantity,+images.url",
          })
        : null;
    const recover = Boolean(query && !initial?.count);
    let search: SearchHelp<{ id: string }> | undefined;
    if (selectedCategory || recover || newest) {
      try {
        const catalogPage = await sdk.client.fetch<{
          products: { id: string }[];
          count: number;
          facets: { specifications?: SpecificationFacet[] };
          search?: SearchHelp<{ id: string }>;
        }>("/store/agestyles/catalog", {
          query: {
            region_id: region.id,
            ...(selectedCategory ? { category_ids: selectedCategory.id } : {}),
            ...(literal ? { literal: "1" } : {}),
            ...(newest ? { sort: "newest" } : {}),
            limit,
            offset: (safePage - 1) * limit,
            ...(query ? { q: query } : {}),
            ...(filtering ? { specs: JSON.stringify(specs) } : {}),
          },
        });
        specifications = catalogPage.facets.specifications ?? [];
        if (recover) search = catalogPage.search;
        if (newest || filtering || (recover && catalogPage.search))
          matching = {
            ids: catalogPage.products.map((product) => product.id),
            count: catalogPage.count,
          };
      } catch {
        if (newest || filtering) throw new Error("No se pudieron aplicar los filtros del catálogo");
      }
    }
    if (matching) {
      const { offers } = await listStoreOffers(sdk.client, { limit: 100 });
      const recommendations = matching.count === 0 ? (search?.featured ?? []) : [];
      const ids = recommendations.length ? recommendations.map((item) => item.id) : matching.ids;
      const listed = ids.length
        ? await sdk.store.product.list({
            region_id: region.id,
            id: ids,
            limit,
            fields: "*variants.calculated_price,+variants.inventory_quantity,+images.url",
          })
        : { products: [] as HttpTypes.StoreProduct[] };
      const order = new Map(ids.map((id, index) => [id, index]));
      const ordered = [...listed.products].sort(
        (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      );
      return {
        products: recommendations.length ? [] : ordered,
        offers,
        categories,
        selectedCategory,
        specifications,
        currency: region.currency_code,
        page: safePage,
        search: search && { ...search, featured: recommendations.length ? ordered : undefined },
        totalProducts: matching.count,
        totalPages: Math.max(1, Math.ceil(matching.count / limit)),
        error: undefined,
      };
    }
    if (!initial) throw new Error("No se pudieron aplicar los filtros del catálogo");
    let result = initial;
    const totalProducts = result.count ?? result.products.length;
    const totalPages = Math.max(1, Math.ceil(totalProducts / limit));
    const effectivePage = Math.min(safePage, totalPages);
    if (effectivePage !== safePage) {
      result = await sdk.store.product.list({
        region_id: region.id,
        limit,
        offset: (effectivePage - 1) * limit,
        ...(query ? { q: query } : {}),
        ...(selectedCategory ? { category_id: selectedCategory.id } : {}),
        fields: "*variants.calculated_price,+variants.inventory_quantity,+images.url",
      });
    }
    const { offers } = await listStoreOffers(sdk.client, { limit: 100 });
    return {
      search: undefined,
      products: result.products,
      offers,
      categories,
      selectedCategory,
      specifications,
      currency: region.currency_code,
      page: effectivePage,
      totalProducts,
      totalPages,
      error: undefined,
    };
  } catch {
    return {
      products: [] as HttpTypes.StoreProduct[],
      offers: [],
      categories: [],
      selectedCategory: undefined,
      specifications: [] as SpecificationFacet[],
      ...emptyPagination,
      error: "No pudimos cargar el catálogo. Inténtalo de nuevo en unos minutos.",
    };
  }
}
export async function getProductByHandle(handle: string) {
  if (!sdk) return undefined;
  try {
    const region = await getRegion();
    if (!region) return undefined;
    const { products } = await listStoreProducts(sdk.client, {
      regionId: region.id,
      handle,
      limit: 1,
    });
    const product = products[0];
    if (!product) return undefined;
    const offers = await listPublicOffers({ productId: product.id, regionId: region.id });
    return { product, offers, currency: region.currency_code };
  } catch {
    return undefined;
  }
}

export async function getCatalogComparison(
  productIds: string[],
): Promise<CatalogComparisonResponse> {
  if (!sdk) throw new Error("La comparación no está disponible.");
  return compareStoreProducts(sdk.client, productIds);
}

/** Public information and chosen look (AG-80) of an open store, in one request. */
export async function getStorePage(handle: string) {
  if (!sdk) return { info: null, template: null };
  return getPublicStorePage(sdk.client, { handle });
}

/**
 * The public price list (AG-82). Until the plans exist in the API (or if it cannot be reached)
 * the page shows the plans approved on 4 dic 2026, so it never goes blank.
 */
export async function getPlans(): Promise<PublicPlans> {
  const live = sdk ? await getPublicPlans(sdk.client) : null;
  if (live?.plans.length) return live;
  const rate = (await getCupRate())?.rate ?? null;
  const trial = INITIAL_PLANS.find((plan) => plan.id === TRIAL_PLAN_ID);
  return {
    plans: INITIAL_PLANS.filter((plan) => plan.id !== TRIAL_PLAN_ID).map((plan) => ({
      id: plan.id,
      name: plan.name,
      description: plan.description,
      price_usd: plan.price_usd,
      custom: CUSTOM_PLAN_IDS.includes(plan.id),
      modules: [...plan.modules],
      limits: { ...plan.limits },
      monthly: planCharge(plan, "monthly", rate),
      annual: planCharge(plan, "annual", rate),
    })),
    trial: trial
      ? { days: TRIAL_DAYS, modules: [...trial.modules], limits: { ...trial.limits } }
      : null,
    referral_months: REFERRAL_REWARD_MONTHS,
    cup_rate: rate,
  };
}

/** Informational CUP-per-USD rate; null when not configured or unreachable. */
export async function getCupRate() {
  if (!sdk) return null;
  const { client } = sdk;
  return cached("cup-rate", () => getCupExchangeRate(client), SLOW_DATA);
}

export type Maintenance = {
  enabled: boolean;
  title: string;
  message: string;
  back_at: string | null;
};

/** Maintenance mode (AG-44), switched from Negocio; never blocks the site if the API fails. */
export async function getMaintenance(): Promise<Maintenance | null> {
  if (!sdk) return null;
  try {
    const { maintenance } = await sdk.client.fetch<{ maintenance: Maintenance }>(
      "/store/agestyles/maintenance",
      { next: { revalidate: 15 } } as never,
    );
    return maintenance;
  } catch {
    return null;
  }
}

/** Categories with products, in the order the shop wants them, for the «Catálogos» menu. */
export async function getMenuCategories(): Promise<PublicProductCategory[]> {
  if (!sdk) return [];
  try {
    const page = await getCategoryPage();
    return page.product_categories
      .filter((category) => (category.products?.length ?? 0) > 0)
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map(({ id, name, handle, rank, parent_category_id }) => ({
        id,
        name,
        handle,
        rank,
        parent_category_id,
      }));
  } catch {
    return [];
  }
}

export type PublicStoreConfig = {
  apiUrl: string;
  publishableKey: string;
  regionId: string;
  currency: string;
};

/**
 * What the browser needs to keep a cart: the public Store API URL, the publishable key (public by
 * design, like the one shipped in the mobile apps) and the region the catalog prices come from.
 */
export async function getPublicStoreConfig(): Promise<PublicStoreConfig | null> {
  if (!sdk || !backendUrl || !publishableKey) return null;
  try {
    const region = await getRegion();
    if (!region) return null;
    return {
      apiUrl: backendUrl,
      publishableKey,
      regionId: region.id,
      currency: region.currency_code,
    };
  } catch {
    return null;
  }
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["es"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

function productSpecs(product: HttpTypes.StoreProduct): { label: string; value: string }[] {
  const specs: { label: string; value: string }[] = [];
  if (product.material) specs.push({ label: "Material", value: product.material });
  if (product.origin_country) {
    specs.push({ label: "País de origen", value: countryName(product.origin_country) });
  }
  const type = (product as { type?: { value?: string } | null }).type?.value;
  if (type) specs.push({ label: "Tipo", value: type });
  return specs;
}

/** Product, stores and variants with price and stock, shaped for the quick view. */
export const getQuickViewData = (handle: string): Promise<QuickViewData | undefined> =>
  cached(`product:${handle}`, () => loadQuickViewData(handle), PRODUCT);

async function loadQuickViewData(handle: string): Promise<QuickViewData | undefined> {
  if (!sdk) return undefined;
  try {
    const region = await getRegion();
    if (!region) return undefined;
    const { products } = await listStoreProducts(sdk.client, {
      regionId: region.id,
      handle,
      limit: 1,
    });
    const product = products[0];
    if (!product) return undefined;
    const [{ offers }, cup] = await Promise.all([
      listStoreOffers(sdk.client, { productId: product.id, regionId: region.id, limit: 100 }),
      getCupRate(),
    ]);
    const images = [
      ...new Set(
        [product.thumbnail, ...(product.images ?? []).map((image) => image.url)].filter(
          (url): url is string => typeof url === "string" && url.length > 0,
        ),
      ),
    ];
    return {
      product: {
        id: product.id,
        handle: product.handle || handle,
        title: product.title,
        description: product.description ?? null,
        thumbnail: product.thumbnail ?? null,
        images,
        category: product.categories?.[0]?.name ?? null,
        specs: productSpecs(product),
      },
      currency: region.currency_code,
      offers: toQuickViewOffers(offers, region.currency_code),
      cupRate: cup ?? null,
    };
  } catch {
    return undefined;
  }
}

type OutfitCard = {
  id: string;
  handle: string | null;
  title: string;
  thumbnail: string | null;
  price: number;
  currency_code: string | null;
  sold_out?: boolean;
};
export async function getProductOutfit(productId: string, sellerId: string): Promise<OutfitCard[]> {
  if (!sdk) return [];
  try {
    const region = await getRegion();
    if (!region) return [];
    const page = await sdk.client.fetch<{ outfit?: OutfitCard[] }>("/store/agestyles/catalog", {
      query: { region_id: region.id, seller_id: sellerId, outfit_for: productId, limit: 1 },
    });
    return (page.outfit ?? []).filter(
      (card) => card.id !== productId && card.handle && !card.sold_out,
    );
  } catch {
    // A recommendation outage must never hide the product itself.
    return [];
  }
}
