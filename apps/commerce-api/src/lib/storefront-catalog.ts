import type { MedusaContainer } from "@medusajs/framework/types";
import { foldText as normalize, searchRank, searchTerms } from "./catalog-search-rules";
import {
  catalogNoveltyComparator,
  publicationDate,
  recordedPublicationDate,
  type PublicationEvidence,
} from "./product-publication";

/**
 * Storefront catalog index (AG-34). Tienda used to download every product and every offer
 * and filter in the browser; this builds, once per region and minute, a light index of the
 * products that can be bought now (an in-stock, priced offer) from the public Store API —
 * the same data and pricing rules the buyer apps already see — and lets the routes filter,
 * sort and paginate it on the server.
 */

export type Rating = { average: number; count: number };
/** Reads the averages of every product; called once per index, not per request. */
type LoadRatings = () => Promise<Map<string, Rating>>;

// Retained when cards are scoped to a seller by spreading, omitted from JSON.
const outfitPhotos = Symbol("outfitPhotos");
// Names the search also looks at: categories above its own, options and characteristics.
const searchNames = Symbol("searchNames");
// Needed to recompute availability when a card is narrowed to a particular seller.
const variantNames = Symbol("variantNames");
// The audit was unavailable and this product has no last verified publication evidence.
const publicationUnknown = Symbol("publicationUnknown");
export type CatalogCard = {
  [searchNames]?: string[];
  [outfitPhotos]?: string[];
  [variantNames]?: NonNullable<StoreProduct["variants"]>;
  [publicationUnknown]?: true;
  id: string;
  title: string;
  handle: string | null;
  thumbnail: string | null;
  /** Public listing photos, with the cover first when present. */
  images?: string[];
  created_at: string | null;
  /** Known first publication; null for older records without evidence. */
  publication_at?: string | null;
  /** Latest verified replenishment after complete depletion in the selected scope. */
  restocked_at?: string | null;
  /** Lowest price among the available offers, in the region's currency. */
  price: number | null;
  currency_code: string | null;
  /** Some variant or store costs more: the card says «desde». */
  price_from?: true;
  /** The offer that price belongs to. */
  price_offer?: { id: string; seller_id: string } | null;
  /** What that price was before its sale (AG-225), and until when it lasts. */
  sale?: { before: number; ends_at: string; hide_end?: true };
  /** Some offer that can be bought is on sale, even if another one is cheaper. */
  on_sale?: true;
  /** Only sold by WhatsApp: the card opens the product instead of adding it to the cart. */
  catalog_only?: true;
  /** Every store that sells it is closed for now (AG-257). */
  store_closed?: true;
  categories: { id: string; name: string }[];
  colors: string[];
  /** Sizes offered (variant-axis attributes named «Talla…»: codifiers of AG-42 or the product's own). */
  sizes: string[];
  brand: string | null;
  sellers: { id: string; name: string }[];
  /** Real option titles of confirmed in-stock, priced offers in this card's scope. */
  available_variant_labels?: string[];
  variants_count: number;
  offers_count: number;
  /** Set when one variant and one available offer: «Agregar» adds it straight away. */
  direct_offer_id: string | null;
  /** Average of its visible reviews (AG-224); absent when it has none. */
  rating?: Rating;
  /** Only for sold-out products kept on show with «Avísame cuando vuelva» (AG-164). */
  sold_out?: true;
};

type StoreProduct = {
  id: string;
  title: string;
  handle?: string | null;
  thumbnail?: string | null;
  images?: { url?: string | null }[] | null;
  metadata?: (Record<string, unknown> & { catalog_specifications?: unknown }) | null;
  created_at?: string | null;
  categories?: { id: string; name: string }[] | null;
  options?: { title?: string | null; values?: { value?: string | null }[] | null }[] | null;
  variants?: { id: string; title?: string | null }[] | null;
  /** Mercur's computed attributes (product-scoped and global ones). */
  attributes?: { name?: string | null; values?: { name?: string | null }[] | null }[] | null;
};
type StoreOffer = {
  id: string;
  product_id: string;
  variant_id: string;
  seller_id: string;
  seller?: { id: string; name: string } | null;
  /** The store takes its orders by WhatsApp: nothing of it goes to the cart (AG-80). */
  catalog_only?: boolean;
  store_closed?: boolean;
  in_stock?: boolean;
  calculated_price?: {
    calculated_amount: number;
    /** The normal price, without its sale. */
    original_amount?: number | null;
    currency_code: string;
  } | null;
  prices?: { amount: number; currency_code: string; min_quantity?: number | null }[] | null;
  sale?: { before: number; ends_at: string; hide_end?: true };
};

const noRatings: LoadRatings = async () => new Map();
type LoadPublications = (ids: string[]) => Promise<Map<string, PublicationEvidence>>;
const noPublications: LoadPublications = async () => new Map();

// Publication dates are independent of prices and stock. Preserve only the last verified
// evidence (including verified absence) across cache refreshes, never yesterday's offers.
const publicationHistory = new Map<string, PublicationEvidence | null>();
const MAX_PUBLICATION_HISTORY = 10_000;
async function catalogPublicationEvidence(ids: string[], load: LoadPublications) {
  try {
    const evidence = new Map(await load(ids));
    if (load !== noPublications) {
      for (const id of ids) {
        const previous = publicationHistory.get(id);
        const found = evidence.get(id);
        // A slow lookup in another region can finish after a newer lookup found the date.
        // Preserve evidence of first publication, never replace it with absence or a later restoration.
        const retained =
          previous?.date && (!found?.date || Date.parse(previous.date) <= Date.parse(found.date))
            ? previous
            : (found ?? previous ?? null);
        if (retained) evidence.set(id, retained);
        publicationHistory.delete(id);
        publicationHistory.set(id, retained);
      }
      while (publicationHistory.size > MAX_PUBLICATION_HISTORY)
        publicationHistory.delete(publicationHistory.keys().next().value!);
    }
    return { evidence, unknown: new Set<string>(), failed: false };
  } catch {
    const evidence = new Map<string, PublicationEvidence>();
    const unknown = new Set<string>();
    for (const id of ids) {
      const previous = publicationHistory.get(id);
      if (previous) evidence.set(id, previous);
      else if (previous === undefined) unknown.add(id);
    }
    return { evidence, unknown, failed: true };
  }
}
/** A store's sale (AG-225), running or still to start; see lib/offer-discounts. */
export type CatalogSale = {
  offer_id: string;
  amount: number;
  before: number;
  starts_at: string | null;
  ends_at: string;
  hide_end?: true;
};
type LoadSales = () => Promise<CatalogSale[]>;
const noSales: LoadSales = async () => [];

const TTL_MS = 60_000;
/** The oldest list a visit may get while the next one is read; `warm-catalog` renews it before. */
const STALE_MS = 10 * 60_000;
const RETRY_MS = 5_000;
const PAGE = 100;
type Index = {
  /** When the next sale starts or ends: the prices of this index are only right until then. */
  until: number;
  /** Until when it may still be served while it is renewed: never past a sale's start or end. */
  staleUntil: number;
  available: CatalogCard[];
  products: { card: CatalogCard; available: StoreOffer[]; exhausted: StoreOffer[] }[];
};
type CacheEntry = {
  until: number;
  staleUntil: number;
  index: Promise<Index>;
  renewing?: boolean;
};
const cache = new Map<string, CacheEntry>();

/** A store changed a price or a sale: the next visit reads them again. */
export const clearCatalogCache = () => cache.clear();

function selfUrl() {
  if (process.env.AGESTYLES_API_SELF_URL)
    return process.env.AGESTYLES_API_SELF_URL.replace(/\/+$/, "");
  const portFlag = process.argv.indexOf("--port");
  const port = portFlag > -1 ? process.argv[portFlag + 1] : process.env.PORT || "9000";
  return `http://127.0.0.1:${port}`;
}

async function fetchAll<T>(
  path: string,
  key: string,
  publishableKey: string,
  query: Record<string, string>,
) {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const url = new URL(`${selfUrl()}${path}`);
    for (const [name, value] of Object.entries({
      ...query,
      limit: String(PAGE),
      offset: String(offset),
    })) {
      url.searchParams.set(name, value);
    }
    const response = await fetch(url, { headers: { "x-publishable-api-key": publishableKey } });
    if (!response.ok) throw new Error(`catalog_index_${response.status}`);
    const body = (await response.json()) as Record<string, unknown> & { count?: number };
    const page = (body[key] as T[]) ?? [];
    rows.push(...page);
    if (page.length < PAGE || rows.length >= Number(body.count ?? 0)) break;
  }
  return rows;
}

function attributeValues(product: StoreProduct, name: RegExp): string[] {
  return (product.attributes ?? [])
    .filter((attribute) => name.test((attribute.name ?? "").trim()))
    .flatMap((attribute) => (attribute.values ?? []).map((value) => (value.name ?? "").trim()))
    .filter(Boolean);
}

/** Clothes sizes in their natural order, then numbers, then the rest. */
const LETTER_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
export function compareSizes(a: string, b: string) {
  const la = LETTER_SIZES.indexOf(a.toUpperCase());
  const lb = LETTER_SIZES.indexOf(b.toUpperCase());
  if (la !== -1 || lb !== -1) return (la === -1 ? 99 : la) - (lb === -1 ? 99 : lb);
  const na = Number(a.replace(",", "."));
  const nb = Number(b.replace(",", "."));
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b, "es");
}

/** Only explicitly marked secondary model photos link products. A shared
 * size chart, removed photo or cover should never generate recommendations. */
export function catalogGallery(product: Pick<StoreProduct, "thumbnail" | "images" | "metadata">) {
  const images = catalogCardImages(product);
  const marked = product.metadata?.agestyles_outfit_photos;
  if (!Array.isArray(marked)) return { images };
  const urls = new Set(marked);
  return { images, [outfitPhotos]: images.slice(1).filter((url) => urls.has(url)) };
}

/** A look uses the same secondary photo URL in each participating gallery.
 * Scan the seller's regional cards before pagination, in gallery order.
 * Never match covers, titles, filenames or offers from a different seller. */
export function outfitProducts(cards: CatalogCard[], productId: string, sellerId: string) {
  const belongs = (card: CatalogCard) => card.sellers.some((s) => s.id === sellerId);
  const source = cards.find((card) => card.id === productId && belongs(card));
  if (!source) return [];
  const photos = source[outfitPhotos] ?? [];
  if (!photos.length) return [];
  const matches: CatalogCard[][] = photos.map(() => []);
  for (const card of cards) {
    if (
      card.id === source.id ||
      card.sold_out ||
      card.price == null ||
      !card.offers_count ||
      !belongs(card)
    )
      continue;
    const index = photos.findIndex((url) => card[outfitPhotos]?.includes(url));
    if (index >= 0) matches[index]!.push(card);
  }
  return matches.flat().slice(0, 12);
}

export function catalogCardImages(product: Pick<StoreProduct, "thumbnail" | "images">): string[] {
  const images = new Set<string>();
  for (const candidate of [
    product.thumbnail,
    ...(product.images ?? []).map((image) => image.url),
  ]) {
    const url = candidate?.trim();
    if (!url) continue;
    images.add(url);
    if (images.size === 12) break;
  }
  return [...images];
}

/**
 * Of a product's sizes or colors, the ones that can still be bought: its variants are named after
 * them («M / Azul»). One that no variant names is kept, because nothing says it is gone.
 */
export function stillSold(
  values: string[],
  variants: { id: string; title?: string | null }[],
  available: ReadonlySet<string>,
): string[] {
  const named = (id: string, value: string) =>
    (variants.find((variant) => variant.id === id)?.title ?? "")
      .split("/")
      .some((part) => part.trim().toLowerCase() === value.trim().toLowerCase());
  return values.filter(
    (value) =>
      !variants.some((variant) => named(variant.id, value)) ||
      variants.some((variant) => available.has(variant.id) && named(variant.id, value)),
  );
}

function offerDetails(
  productOffers: StoreOffer[],
  soldOut: boolean,
  variantsCount: number,
  variants: NonNullable<StoreProduct["variants"]> = [],
) {
  const prices = productOffers
    .flatMap((offer) => {
      const price = offer.calculated_price ?? offer.prices?.[0];
      return price ? [{ offer, price }] : [];
    })
    .map(({ offer, price }) => ({
      offer,
      amount: Number("calculated_amount" in price ? price.calculated_amount : price.amount),
      currency: price.currency_code,
    }));
  const cheapest = prices.sort((a, b) => a.amount - b.amount)[0];
  const confirmed = new Set(
    prices
      .filter(
        ({ offer, amount, currency }) =>
          !soldOut &&
          offer.in_stock === true &&
          Number.isFinite(offer.calculated_price?.calculated_amount) &&
          amount >= 0 &&
          !!currency &&
          currency === cheapest?.currency,
      )
      .map(({ offer }) => offer.variant_id),
  );
  const availableLabels = [
    ...new Set(
      variants
        .filter(({ id }) => confirmed.has(id))
        .map(({ title }) => title?.trim() ?? "")
        .filter(
          (title) =>
            title && !/^(?:default(?: variant)?|__default__|única|variante única)$/i.test(title),
        ),
    ),
  ].sort(compareSizes);
  const sellers = new Map(
    productOffers.map((offer) => [
      offer.seller_id,
      { id: offer.seller_id, name: offer.seller?.name ?? offer.seller_id },
    ]),
  );
  return {
    price: cheapest?.amount ?? null,
    currency_code: cheapest?.currency ?? null,
    ...(cheapest && prices[prices.length - 1]!.amount > cheapest.amount
      ? { price_from: true as const }
      : {}),
    // Its store may have its own rate, or a fixed price in CUP: the card has to show that one.
    price_offer: cheapest ? { id: cheapest.offer.id, seller_id: cheapest.offer.seller_id } : null,
    ...(cheapest?.offer.sale ? { sale: cheapest.offer.sale } : {}),
    ...(!soldOut && productOffers.some((offer) => offer.sale) ? { on_sale: true as const } : {}),
    sellers: [...sellers.values()],
    ...(productOffers.every((offer) => offer.catalog_only) ? { catalog_only: true as const } : {}),
    ...(productOffers.every((offer) => offer.store_closed) ? { store_closed: true as const } : {}),
    available_variant_labels: availableLabels,
    offers_count: productOffers.length,
    direct_offer_id:
      !soldOut &&
      variantsCount === 1 &&
      productOffers.length === 1 &&
      !productOffers[0].catalog_only &&
      !productOffers[0].store_closed
        ? productOffers[0].id
        : null,
    ...(soldOut ? { sold_out: true as const } : {}),
  };
}

type StoreCategory = { id: string; name: string; parent_category_id?: string | null };

/** «Ropa» also finds what is only in «Vestidos», inside of it. */
function categoriesAbove(ids: string[], tree: Map<string, StoreCategory>): string[] {
  const names = new Set<string>();
  for (const id of ids) {
    let parent = tree.get(id)?.parent_category_id;
    for (let depth = 0; parent && depth < 5; depth++) {
      const category = tree.get(parent);
      if (category) names.add(category.name);
      parent = category?.parent_category_id;
    }
  }
  return [...names];
}

type StoreSeller = { id: string; metadata?: Record<string, unknown> | null };

async function buildIndex(
  regionId: string,
  publishableKey: string,
  loadSales: LoadSales,
  loadRatings: LoadRatings,
  loadPublications: LoadPublications,
): Promise<Index> {
  const startedAt = Date.now();
  // Read before the prices: a sale created in between is only missing its label for a minute.
  const sales = await loadSales().catch((): CatalogSale[] => []);
  const running = new Map(
    sales
      .filter((sale) => !sale.starts_at || Date.parse(sale.starts_at) <= startedAt)
      .map((sale) => [sale.offer_id, sale]),
  );
  const nextChange = Math.min(
    ...sales
      .flatMap((sale) => [sale.starts_at, sale.ends_at])
      .map((at) => (at ? Date.parse(at) : 0))
      .filter((at) => at > startedAt),
  );
  const until = Math.min(startedAt + TTL_MS, nextChange);
  const [products, offers, sellers, ratings, categories] = await Promise.all([
    fetchAll<StoreProduct>("/store/products", "products", publishableKey, {
      region_id: regionId,
      fields:
        "id,title,handle,thumbnail,images.url,metadata,created_at,*categories,*options,*options.values,variants.id,variants.title,*product_attribute_values,product_attribute_values.attribute.name",
    }),
    fetchAll<StoreOffer>("/store/offers", "offers", publishableKey, {
      region_id: regionId,
      // AG-317/320: preserve the computed prices and stock, without unused offer fields.
      fields:
        "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock",
    }),
    // The offers never say how their store sells, only the public list of stores does (AG-203).
    fetchAll<StoreSeller>("/store/sellers", "sellers", publishableKey, {
      fields: "id,metadata",
    }).catch((): StoreSeller[] => []),
    loadRatings().catch(() => new Map<string, Rating>()),
    fetchAll<StoreCategory>("/store/product-categories", "product_categories", publishableKey, {
      fields: "id,name,parent_category_id",
    }).catch((): StoreCategory[] => []),
  ]);
  const publications = await catalogPublicationEvidence(
    products.filter((product) => !recordedPublicationDate(product)).map(({ id }) => id),
    loadPublications,
  );
  const tree = new Map(categories.map((category) => [category.id, category]));
  const catalogOnly = new Set(
    sellers
      .filter(
        ({ metadata }) =>
          (metadata?.agestyles_sales as { mode?: string } | undefined)?.mode === "catalog_whatsapp",
      )
      .map(({ id }) => id),
  );
  // ESM from a CommonJS build, as in the other files that read the rules of `@agestyles/domain`.
  const { activeClosure } = (await import("@agestyles/domain/store-closure")) as unknown as {
    activeClosure(stored: unknown): object | null;
  };
  const closed = new Set(
    sellers
      .filter(({ metadata }) => activeClosure(metadata?.agestyles_closure))
      .map(({ id }) => id),
  );
  const available = new Map<string, StoreOffer[]>();
  const exhausted = new Map<string, StoreOffer[]>();
  for (const offer of offers) {
    const priced = Boolean(offer.calculated_price || offer.prices?.length);
    if (!priced) continue;
    const group = offer.in_stock === false ? exhausted : available;
    const sale = running.get(offer.id);
    const before = sale
      ? Math.min(sale.before, Number(offer.calculated_price?.original_amount ?? sale.before))
      : 0;
    // Only when it is the price Medusa charges: a lower normal price leaves the sale out.
    const applied =
      sale &&
      before > sale.amount &&
      Number(offer.calculated_price?.calculated_amount) === sale.amount;
    // Keep only card data for the regional cache, never whole seller or inventory records.
    const rows = group.get(offer.product_id) ?? [];
    rows.push({
      id: offer.id,
      product_id: offer.product_id,
      variant_id: offer.variant_id,
      seller_id: offer.seller_id,
      seller: offer.seller ? { id: offer.seller.id, name: offer.seller.name } : null,
      catalog_only: catalogOnly.has(offer.seller_id),
      store_closed: closed.has(offer.seller_id),
      in_stock: offer.in_stock,
      calculated_price: offer.calculated_price,
      prices: offer.prices?.filter((price) => !price.min_quantity).slice(0, 1),
      ...(applied
        ? {
            sale: {
              before,
              ends_at: sale.ends_at,
              ...(sale.hide_end ? { hide_end: true as const } : {}),
            },
          }
        : {}),
    });
    group.set(offer.product_id, rows);
  }
  const index: Index = {
    until: publications.failed ? Math.min(until, startedAt + RETRY_MS) : until,
    staleUntil: publications.failed
      ? Math.min(until, startedAt + RETRY_MS)
      : Math.min(startedAt + STALE_MS, nextChange),
    available: [],
    products: [],
  };
  for (const product of products) {
    const soldOut = !available.has(product.id);
    // A sold-out product keeps the price and the store it had.
    const productOffers = available.get(product.id) ?? exhausted.get(product.id);
    if (!productOffers?.length) continue;
    const variantsCount = product.variants?.length ?? 0;
    const sellable = new Set(productOffers.map((offer) => offer.variant_id));
    const sold = (values: string[]) => stillSold(values, product.variants ?? [], sellable);
    const rating = ratings.get(product.id);
    const card: CatalogCard = {
      id: product.id,
      title: product.title,
      handle: product.handle ?? null,
      thumbnail: product.thumbnail ?? null,
      ...catalogGallery(product),
      [variantNames]: product.variants ?? [],
      [searchNames]: [
        ...categoriesAbove(
          (product.categories ?? []).map(({ id }) => id),
          tree,
        ),
        ...(product.options ?? []).flatMap((option) =>
          (option.values ?? []).map(({ value }) => value ?? ""),
        ),
        // Its characteristics: «pantalón hombre», «bolso cuero».
        ...Object.values(product.metadata?.catalog_specifications ?? {}).filter(
          (value): value is string => typeof value === "string",
        ),
      ],
      created_at: product.created_at ?? null,
      publication_at: publicationDate(product, publications.evidence.get(product.id)),
      ...(publications.unknown.has(product.id) ? { [publicationUnknown]: true as const } : {}),

      categories: (product.categories ?? []).map((category) => ({
        id: category.id,
        name: category.name,
      })),
      colors: sold([
        ...new Set(
          [
            ...(product.options ?? [])
              .filter((option) => /^colou?r$/i.test(option.title ?? ""))
              .flatMap((option) => (option.values ?? []).map((value) => value.value ?? "")),
            ...attributeValues(product, /^colou?r$/i),
          ].filter(Boolean),
        ),
      ]),
      sizes: sold([...new Set(attributeValues(product, /^talla/i))]),
      brand: attributeValues(product, /^marca$/i)[0] ?? null,
      variants_count: variantsCount,
      ...(rating ? { rating } : {}),
      ...offerDetails(productOffers, soldOut, variantsCount, product.variants ?? []),
    };
    if (!soldOut) index.available.push(card);
    index.products.push({
      card,
      available: available.get(product.id) ?? [],
      exhausted: exhausted.get(product.id) ?? [],
    });
  }
  return index;
}

/**
 * Cached per region and publishable key for a minute; a failed build is not cached. Reading the
 * whole catalog takes seconds, so after that minute the previous list is served while one request
 * renews it behind (AG-360): nobody waits, and only for `STALE_MS`.
 */
function cachedIndex(
  regionId: string,
  publishableKey: string,
  loadSales: LoadSales,
  loadRatings: LoadRatings,
  loadPublications: LoadPublications,
): Promise<Index> {
  const key = `${regionId}:${publishableKey}`;
  const build = () =>
    buildIndex(regionId, publishableKey, loadSales, loadRatings, loadPublications);
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now <= hit.until) return hit.index;
  if (hit && now <= hit.staleUntil) {
    if (!hit.renewing) {
      hit.renewing = true;
      build().then(
        (built) => {
          // A store may have changed something meanwhile: then this list is already old.
          if (cache.get(key) === hit)
            cache.set(key, {
              until: built.until,
              staleUntil: built.staleUntil,
              index: Promise.resolve(built),
            });
        },
        () => {
          hit.renewing = false;
          hit.until = Math.min(Date.now() + RETRY_MS, hit.staleUntil);
        },
      );
    }
    return hit.index;
  }
  const index = build();
  const entry: CacheEntry = { until: now + TTL_MS, staleUntil: now + TTL_MS, index };
  cache.set(key, entry);
  index.then(
    (built) => {
      entry.until = built.until;
      entry.staleUntil = built.staleUntil;
    },
    () => {
      if (cache.get(key) === entry) cache.delete(key);
    },
  );
  return index;
}

/** How long a browser may keep a list: never past the start or the end of a sale. */
export function catalogMaxAge(regionId: string, publishableKey: string) {
  const until = cache.get(`${regionId}:${publishableKey}`)?.until ?? 0;
  return Math.max(0, Math.min(30, Math.floor((until - Date.now()) / 1000)));
}

/** The products that can be bought now. */
export async function catalogIndex(
  regionId: string,
  publishableKey: string,
  loadSales: LoadSales = noSales,
  loadRatings: LoadRatings = noRatings,
  loadPublications: LoadPublications = noPublications,
): Promise<CatalogCard[]> {
  return (await cachedIndex(regionId, publishableKey, loadSales, loadRatings, loadPublications))
    .available;
}

/** Apply each shop's restock choice after caching. A shop may be out of stock while another still sells. */
export async function catalogWithSoldOut(
  regionId: string,
  publishableKey: string,
  shown: Map<string, Set<string | null>>,
  sellerId?: string,
  loadSales: LoadSales = noSales,
  loadRatings: LoadRatings = noRatings,
  selection?: Pick<CatalogQuery, "size" | "color">,
  loadPublications: LoadPublications = noPublications,
): Promise<CatalogCard[]> {
  const index = await cachedIndex(
    regionId,
    publishableKey,
    loadSales,
    loadRatings,
    loadPublications,
  );
  if (!sellerId && !shown.size) return index.available;
  const cards: CatalogCard[] = [];
  for (const { card, available, exhausted } of index.products) {
    if (!sellerId && available.length) {
      cards.push(card);
      continue;
    }
    const options = [selection?.size, selection?.color].filter((v): v is string => !!v);
    const local = available.filter((offer) => {
      if (offer.seller_id !== sellerId) return false;
      if (!options.length) return true;
      const title = card[variantNames]?.find((v) => v.id === offer.variant_id)?.title;
      return (
        offer.in_stock === true &&
        Number.isFinite(offer.calculated_price?.calculated_amount) &&
        options.every((o) => matchesVariant(title, o))
      );
    });
    if (options.length && !local.length) continue;
    const sellers = shown.get(card.id);
    const offers = local.length
      ? local
      : exhausted.filter(
          (offer) =>
            (!sellerId || sellerId === offer.seller_id) &&
            (sellers?.has(null) || sellers?.has(offer.seller_id)),
        );
    if (offers.length)
      cards.push({
        ...card,
        // Another store's sale must not stay on the card of this one.
        sale: undefined,
        on_sale: undefined,
        ...(selection?.size ? { sizes: [selection.size] } : {}),
        ...(selection?.color ? { colors: [selection.color] } : {}),
        ...offerDetails(offers, !local.length, card.variants_count, card[variantNames]),
      });
  }
  return cards;
}

/** Public offers of one product in one store, with the price a buyer sees now. Not cached. */
export function matchesVariant(title: string | null | undefined, option: string) {
  return (
    title?.split("/").some((part) => normalize(part.trim()) === normalize(option.trim())) ?? false
  );
}

export async function publicOffers(
  publishableKey: string,
  sellerId: string,
  productId: string,
  variants?: ReadonlySet<string>,
): Promise<{ id: string; usd: number }[]> {
  const [region] = await fetchAll<{ id: string }>("/store/regions", "regions", publishableKey, {});
  const offers = await fetchAll<StoreOffer>("/store/offers", "offers", publishableKey, {
    region_id: region?.id ?? "",
    seller_id: sellerId,
    product_id: productId,
    fields: "+in_stock,+calculated_price",
  });
  const priced = offers.flatMap((offer) =>
    offer.seller_id === sellerId &&
    offer.product_id === productId &&
    (!variants ||
      (variants.has(offer.variant_id) &&
        offer.in_stock === true &&
        Number.isFinite(offer.calculated_price?.calculated_amount))) &&
    offer.calculated_price?.currency_code === "usd"
      ? [
          {
            id: offer.id,
            usd: Number(offer.calculated_price.calculated_amount),
            in_stock: offer.in_stock,
          },
        ]
      : [],
  );
  const available = priced.filter((offer) => offer.in_stock !== false);
  return (available.length ? available : priced).map(({ id, usd }) => ({ id, usd }));
}

/**
 * Variants some store can sell right now, asked to the public Store API like the catalog, so an
 * alert never says something the buyer would not see. Not cached.
 */
export async function sellableVariants(
  scope: Pick<MedusaContainer, "resolve">,
  sellerId?: string,
): Promise<Set<string>> {
  const query = scope.resolve("query") as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters?: Record<string, unknown>;
    }): Promise<{ data: Record<string, unknown>[] }>;
  };
  const [{ data: keys }, { data: regions }] = await Promise.all([
    query.graph({
      entity: "api_key",
      fields: ["token", "revoked_at"],
      filters: { type: "publishable" },
    }),
    query.graph({ entity: "region", fields: ["id"] }),
  ]);
  const key = keys.find((entry) => !entry.revoked_at)?.token;
  if (typeof key !== "string") throw new Error("There is no publishable API key.");
  const variants = new Set<string>();
  for (const region of regions as { id: string }[]) {
    const offers = await fetchAll<StoreOffer>("/store/offers", "offers", key, {
      region_id: region.id,
      fields: "+in_stock,+calculated_price",
    });
    for (const offer of offers)
      if (
        (!sellerId || offer.seller_id === sellerId) &&
        offer.in_stock !== false &&
        (offer.calculated_price || offer.prices?.length)
      )
        variants.add(offer.variant_id);
  }
  return variants;
}

export const CATALOG_SORTS = [
  "featured",
  "newest",
  "price_asc",
  "price_desc",
  "name_asc",
  "name_desc",
] as const;

export type CatalogQuery = {
  literal?: boolean;
  q?: string;
  category_ids?: string[];
  seller_id?: string;
  min_price?: number;
  max_price?: number;
  color?: string;
  size?: string;
  brand?: string;
  on_sale?: boolean;
  /** A store's own section (AG-35), resolved to its product ids by the route. */
  section?: string;
  /** Those of the section, or the ones chosen in a shared link (AG-227). */
  product_ids?: Set<string>;
  /** Products matching the chosen characteristics (AG-124), resolved by the route. */
  specification_ids?: Set<string>;
  sort?: (typeof CATALOG_SORTS)[number];
  offset: number;
  limit: number;
};

const num = (value: unknown) => {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};

export function parseCatalogQuery(raw: Record<string, unknown>): CatalogQuery {
  const ids =
    typeof raw.category_ids === "string" ? raw.category_ids.split(",").filter(Boolean) : [];
  const sort = (CATALOG_SORTS as readonly string[]).includes(String(raw.sort))
    ? (raw.sort as CatalogQuery["sort"])
    : "featured";
  return {
    ...(raw.literal === "1" ? { literal: true } : {}),
    q: typeof raw.q === "string" && raw.q.trim() ? raw.q.trim().slice(0, 100) : undefined,
    category_ids: ids.slice(0, 50),
    seller_id: typeof raw.seller_id === "string" && raw.seller_id ? raw.seller_id : undefined,
    min_price: num(raw.min_price),
    max_price: num(raw.max_price),
    color: typeof raw.color === "string" && raw.color ? raw.color : undefined,
    size: typeof raw.size === "string" && raw.size ? raw.size.slice(0, 20) : undefined,
    brand: typeof raw.brand === "string" && raw.brand ? raw.brand.slice(0, 80) : undefined,
    ...(raw.on_sale === "1" ? { on_sale: true } : {}),
    section:
      typeof raw.section === "string" && /^sec_[a-z0-9]{1,30}$/.test(raw.section)
        ? raw.section
        : undefined,
    sort,
    offset: Math.max(0, Math.floor(num(raw.offset) ?? 0)),
    limit: Math.min(48, Math.max(1, Math.floor(num(raw.limit) ?? 24))),
  };
}

/** What a product answers to, beyond its title. */
const searchable = (card: CatalogCard) => [
  ...card.categories.map(({ name }) => name),
  ...(card[searchNames] ?? []),
  ...(card.brand ? [card.brand] : []),
  ...card.sellers.map(({ name }) => name),
  ...card.colors,
  ...card.sizes,
];

/** Search, category, store, section and price: the set the facets describe. */
export function baseFilter(cards: CatalogCard[], query: CatalogQuery) {
  const terms = query.q ? searchTerms(query.q) : null;
  const categories = new Set(query.category_ids ?? []);
  return cards.filter(
    (card) =>
      (!terms || searchRank(terms, card.title, searchable(card)) !== null) &&
      (!categories.size || card.categories.some((category) => categories.has(category.id))) &&
      (!query.seller_id || card.sellers.some((seller) => seller.id === query.seller_id)) &&
      (!query.product_ids || query.product_ids.has(card.id)) &&
      (query.min_price === undefined || (card.price ?? 0) >= query.min_price) &&
      (query.max_price === undefined || (card.price ?? 0) <= query.max_price),
  );
}

// One insertion, deletion, substitution or adjacent transposition, in linear time.
function nearWord(a: string, b: string) {
  if (a.length > b.length) return nearWord(b, a);
  if (a.length < 4 || b.length - a.length > 1 || !/^[a-z]+$/.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

function matchesOptions(card: CatalogCard, query: CatalogQuery) {
  return (
    (!query.color || card.colors.includes(query.color)) &&
    (!query.size || card.sizes.includes(query.size)) &&
    (!query.brand || card.brand === query.brand) &&
    (!query.on_sale || card.on_sale === true) &&
    (!query.specification_ids || query.specification_ids.has(card.id))
  );
}

// Choose a single spelling grounded in available titles, never a mix of unrelated matches.
export function resolveCatalogSearch(cards: CatalogCard[], query: CatalogQuery) {
  const direct = baseFilter(cards, query);
  if (!query.q || direct.some((card) => matchesOptions(card, query))) return { filtered: direct };
  const pool = baseFilter(cards, { ...query, q: undefined }).filter((card) =>
    matchesOptions(card, query),
  );
  const terms = normalize(query.q).split(/\s+/);
  const candidates = new Map<string, number>();
  if (
    !direct.length &&
    !query.literal &&
    terms.length <= 8 &&
    terms.some((word) => word.length >= 4)
  ) {
    for (const card of pool) {
      const words = card.title.split(/\s+/);
      const tokens = words.map(normalize);
      for (let start = 0; start <= words.length - terms.length; start++) {
        let edits = 0;
        const match = terms.every((term, i) => {
          const token = tokens[start + i];
          return token === term || (++edits === 1 && nearWord(term, token));
        });
        if (!match) continue;
        const phrase = words.slice(start, start + terms.length).join(" ");
        candidates.set(phrase, (candidates.get(phrase) ?? 0) + 1);
        break;
      }
    }
  }
  const corrected = [...candidates].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"),
  )[0]?.[0];
  if (corrected) return { filtered: baseFilter(cards, { ...query, q: corrected }), corrected };
  const groups = new Map<string, { id: string; name: string; count: number }>();
  if (!query.category_ids?.length)
    for (const card of pool) {
      for (const category of card.categories) {
        const group = groups.get(category.id) ?? { ...category, count: 0 };
        group.count++;
        groups.set(category.id, group);
      }
    }
  return {
    filtered: direct,
    alternatives: [...groups.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"))
      .slice(0, 5),
  };
}

/** Filters, sorts and pages the index; facets describe the filtered set before paging. */
export function queryCatalog(
  cards: CatalogCard[],
  query: CatalogQuery,
  featuredIds: string[] = [],
  search = resolveCatalogSearch(cards, query),
) {
  const { filtered } = search;
  const facets = {
    categories: [
      ...new Map(filtered.flatMap((card) => card.categories).map((c) => [c.name, c])).values(),
    ]
      .map((category) => ({ ...category }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    colors: [...new Set(filtered.flatMap((card) => card.colors))].sort((a, b) =>
      a.localeCompare(b, "es"),
    ),
    on_sale: filtered.some((card) => card.on_sale),
    max_price: Math.max(0, ...filtered.map((card) => card.price ?? 0)),
    sizes: [...new Set(filtered.flatMap((card) => card.sizes))].sort(compareSizes),
    brands: [
      ...new Set(filtered.map((card) => card.brand).filter((brand): brand is string => !!brand)),
    ].sort((a, b) => a.localeCompare(b, "es")),
  };
  const colored = filtered.filter((card) => matchesOptions(card, query));
  const rank = new Map(featuredIds.map((id, index) => [id, index]));
  // Searching, what has it in the title goes before what only has it in its category or store.
  const terms = query.q ? searchTerms(search.corrected ?? query.q) : null;
  const relevance = new Map(
    terms
      ? colored.map((card) => [card, searchRank(terms, card.title, searchable(card)) ?? 3])
      : [],
  );
  const newestFirst = catalogNoveltyComparator();
  const sorted = [...colored].sort((a, b) => {
    // What cannot be bought now goes last, whatever the order.
    if (Boolean(a.sold_out) !== Boolean(b.sold_out)) return a.sold_out ? 1 : -1;
    if (query.sort === "price_asc") return (a.price ?? Infinity) - (b.price ?? Infinity);
    if (query.sort === "price_desc") return (b.price ?? -Infinity) - (a.price ?? -Infinity);
    if (query.sort === "name_asc") return a.title.localeCompare(b.title, "es", { numeric: true });
    if (query.sort === "name_desc") return b.title.localeCompare(a.title, "es", { numeric: true });
    if (query.sort === "newest") return newestFirst(a, b);
    const closer = (relevance.get(a) ?? 0) - (relevance.get(b) ?? 0);
    if (closer) return closer;
    // «Destacados» first, in their order; then the newest.
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    if (ra !== rb) return ra - rb;
    return newestFirst(a, b);
  });
  // Only ignore the missing text. Scope, availability, options and editorial order still apply.
  const featured =
    query.q && !colored.length && rank.size
      ? baseFilter(
          cards.filter((card) => rank.has(card.id) && !card.sold_out),
          { ...query, q: undefined },
        )
          .filter((card) => matchesOptions(card, query))
          .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
          .slice(0, 8)
      : [];
  return {
    ...(query.q
      ? {
          search: {
            original: query.q,
            corrected: colored.length ? search.corrected : undefined,
            alternatives: search.alternatives ?? [],
            ...(featured.length ? { featured } : {}),
          },
        }
      : {}),
    ...(colored.some((card) => card[publicationUnknown])
      ? { publication_history_unavailable: true as const }
      : {}),
    products: sorted.slice(query.offset, query.offset + query.limit),
    count: sorted.length,
    offset: query.offset,
    limit: query.limit,
    facets,
  };
}
