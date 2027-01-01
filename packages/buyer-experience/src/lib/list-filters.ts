export type CatalogSort =
  "featured" | "newest" | "price_asc" | "price_desc" | "name_asc" | "name_desc";

export type CatalogFilters = {
  sort: CatalogSort;
  category: string | null;
  minPrice: string;
  maxPrice: string;
  color: string | null;
  size: string | null;
  brand: string | null;
  onSale: boolean;
  /** Chosen characteristics of the category's family (AG-124). */
  specs: Record<string, string>;
};

export const EMPTY_FILTERS: CatalogFilters = {
  sort: "featured",
  category: null,
  minPrice: "",
  maxPrice: "",
  color: null,
  size: null,
  brand: null,
  onSale: false,
  specs: {},
};

const SORTS: CatalogSort[] = [
  "featured",
  "newest",
  "price_asc",
  "price_desc",
  "name_asc",
  "name_desc",
];

/** How many filters are on (for the «Filtros» badge). The order is not one: it has its own button. */
export function activeFilterCount(filters: CatalogFilters): number {
  return (
    [
      Boolean(filters.category),
      Boolean(filters.minPrice.trim()),
      Boolean(filters.maxPrice.trim()),
      Boolean(filters.color),
      Boolean(filters.size),
      Boolean(filters.brand),
      filters.onSale,
    ].filter(Boolean).length + Object.keys(filters.specs ?? {}).length
  );
}

export function parsePrice(value: string): number | null {
  const parsed = Number(value.replace(",", ".").trim());
  return value.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function priceBounds(filters: CatalogFilters) {
  return { min: parsePrice(filters.minPrice), max: parsePrice(filters.maxPrice) };
}

/** A minimum above the maximum finds nothing, and the list has to say why. */
export function pricesCrossed(filters: CatalogFilters): boolean {
  const { min, max } = priceBounds(filters);
  return min !== null && max !== null && min > max;
}

/** What a list is showing besides the page it is: it travels in the web address (AG-304). */
export type ListView = { filters: CatalogFilters; section: string | null; q: string };

type Param = string | string[] | undefined;
const KEYS = [
  "q",
  "orden",
  "cat",
  "min",
  "max",
  "color",
  "talla",
  "marca",
  "rebajas",
  "detalles",
  "seccion",
] as const;
export type ListParams = Record<(typeof KEYS)[number], string | undefined>;

/** Every key is present, so setting them also takes away the ones no longer in use. */
export const NO_LIST_PARAMS = Object.fromEntries(KEYS.map((key) => [key, undefined])) as ListParams;

function readSpecs(value: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string" && entry[1] !== "";
      }),
    );
  } catch {
    return {};
  }
}

export function listViewFromParams(params: Record<string, Param>): ListView {
  const get = (key: (typeof KEYS)[number]) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  return {
    filters: {
      sort: SORTS.find((sort) => sort === get("orden")) ?? "featured",
      category: get("cat") || null,
      minPrice: get("min"),
      maxPrice: get("max"),
      color: get("color") || null,
      size: get("talla") || null,
      brand: get("marca") || null,
      onSale: get("rebajas") === "1",
      specs: get("detalles") ? readSpecs(get("detalles")) : {},
    },
    section: get("seccion") || null,
    q: get("q").trim(),
  };
}

export function listParams({ filters, section, q }: ListView): ListParams {
  return {
    q: q || undefined,
    orden: filters.sort === "featured" ? undefined : filters.sort,
    cat: filters.category ?? undefined,
    min: filters.minPrice.trim() || undefined,
    max: filters.maxPrice.trim() || undefined,
    color: filters.color ?? undefined,
    talla: filters.size ?? undefined,
    marca: filters.brand ?? undefined,
    rebajas: filters.onSale ? "1" : undefined,
    detalles: Object.keys(filters.specs).length ? JSON.stringify(filters.specs) : undefined,
    seccion: section ?? undefined,
  };
}
