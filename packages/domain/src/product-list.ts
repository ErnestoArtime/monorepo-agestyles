/** Shared structural subset used by Negocio lists and the future read-only API. */
type SellerProduct = {
  id: string;
  title: string;
  status?: string;
  created_at?: string;
  metadata?: Record<string, unknown> | null;
  categories?: { id: string; name: string }[] | null;
  variants?: { id: string; title?: string; sku?: string | null }[];
};

/** Finding a product in the store's list (AG-235): everything is already loaded, so it is instant. */

export type Choice = { value: string; label: string; count: number };
export type StockFilter = "out" | "low" | "unpriced" | "sale";

export const LOW_STOCK = 2;

/** Without accents or capitals: «pantalon» finds «Pantalón». */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** «S / Blanco» → «S», «Blanco». The only variant of a product has no options to choose. */
const optionsOf = (item: SellerProduct) => [
  ...new Set(
    (item.variants ?? []).flatMap(({ title }) =>
      !title || /^default( variant)?$/i.test(title.trim())
        ? []
        : title
            .split("/")
            .map((part) => part.trim())
            .filter(Boolean),
    ),
  ),
];

const firstWord = (item: SellerProduct) => plain(item.title ?? "").match(/^[a-zñ]{3,}/)?.[0] ?? "";

/** «pantalón» and «pantalones» are the same kind when the store uses both. */
function kindKeys(items: SellerProduct[]) {
  const words = new Set(items.map(firstWord).filter(Boolean));
  return (item: SellerProduct) => {
    const word = firstWord(item);
    const single = [/es$/, /s$/]
      .map((end) => word.replace(end, ""))
      .find((w) => w !== word && words.has(w));
    return single ?? word;
  };
}

/** Every word written has to be somewhere: the name, a SKU, a size or colour, or the category. */
export function searchProducts(items: SellerProduct[], query: string) {
  const tokens = plain(query).split(/\s+/).filter(Boolean);
  const words = tokens.filter(
    (word, i) => word !== "talla" || !SIZES.includes(tokens[i + 1]?.toUpperCase()),
  );
  if (!words.length) return items;
  return items.filter((item) => {
    const text = plain(
      [
        item.title,
        ...(item.categories ?? []).map(({ name }) => name),
        ...(item.variants ?? []).flatMap(({ title, sku }) => [title, sku]),
      ]
        .filter(Boolean)
        .join(" "),
    );
    return words.every((word) => {
      if (/^(pullover|pulover)(es|s)?$|^camisetas?$/.test(word))
        return /\b(pullover|pulover)(es|s)?\b|\bcamisetas?\b/.test(text);
      if (SIZES.includes(word.toUpperCase()))
        return optionsOf(item).some((label) => plain(label) === word);
      return text.includes(word);
    });
  });
}

const byCount = (a: Choice, b: Choice) =>
  b.count - a.count || a.label.localeCompare(b.label, "es", { numeric: true });

function tally(entries: { value: string; label: string }[]) {
  const found = new Map<string, Choice>();
  for (const { value, label } of entries) {
    const row = found.get(value) ?? { value, label, count: 0 };
    row.count += 1;
    found.set(value, row);
  }
  return [...found.values()];
}

/** The categories the store really uses, the fullest first. */
export const categoryChoices = (items: SellerProduct[]) =>
  tally(
    items.flatMap((item) =>
      (item.categories ?? []).map(({ id, name }) => ({ value: id, label: name })),
    ),
  ).sort(byCount);

/**
 * «Camiseta», «Polo»…: the first word of the names, for stores with nearly everything in one
 * category. Only what two products share, and only if it separates something.
 */
export function kindChoices(items: SellerProduct[]) {
  const keyOf = kindKeys(items);
  const kinds = tally(
    items.flatMap((item) => {
      const value = keyOf(item);
      return value ? [{ value, label: (item.title ?? "").trim().split(/[^\p{L}]/u)[0] }] : [];
    }),
  ).filter(({ count }) => count > 1);
  return kinds.length > 1 || (kinds[0] && kinds[0].count < items.length)
    ? kinds.sort(byCount).slice(0, 12)
    : [];
}

const SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
export function shareOption(items: SellerProduct[], option: string | null, query: string) {
  const value =
    option ??
    plain(query)
      .split(/\s+/)
      .find((w) => SIZES.includes(w.toUpperCase()));
  if (!value) return undefined;
  const label = items.flatMap(optionsOf).find((o) => plain(o) === value);
  if (!label) return undefined;
  return {
    key:
      SIZES.includes(label.toUpperCase()) || /^\d/.test(label)
        ? ("talla" as const)
        : ("color" as const),
    label,
  };
}

export function sharePrice<T extends { amount: number; from: boolean }>(
  item: SellerProduct,
  prices: ReadonlyMap<string, T>,
  option?: string,
) {
  if (item.status?.toLowerCase() !== "published" || isArchived(item)) return;
  const matching = (item.variants ?? []).flatMap((v) => {
    if (option && !v.title?.split("/").some((part) => plain(part) === plain(option))) return [];
    const price = prices.get(v.id);
    return price ? [price] : [];
  });
  const first = matching.sort((a, b) => a.amount - b.amount)[0];
  return first && { ...first, from: matching.some((p) => p.from || p.amount !== first.amount) };
}

const sizeRank = (label: string) => {
  const at = SIZES.indexOf(label.toUpperCase());
  return at >= 0 ? at : /^\d/.test(label) ? 50 : 100;
};

/**
 * Sizes and colours of the store: letters in their order, then numbers, then the rest. In the whole
 * store one that a single product has is noise; among a few products it is a size like any other.
 */
export const optionChoices = (items: SellerProduct[], least = 2) =>
  tally(items.flatMap((item) => optionsOf(item).map((label) => ({ value: plain(label), label }))))
    .filter(({ count }) => count >= least)
    .sort(
      (a, b) =>
        sizeRank(a.label) - sizeRank(b.label) ||
        a.label.localeCompare(b.label, "es", { numeric: true }),
    )
    .slice(0, 40);

export type ProductFilters = {
  category: string | null;
  kind: string | null;
  option: string | null;
  stock: StockFilter | null;
};
export const NO_FILTERS: ProductFilters = { category: null, kind: null, option: null, stock: null };

/** What the list knows of each product besides its record. */
export type ProductFacts = {
  stock: ReadonlyMap<string, number>;
  prices: ReadonlyMap<string, unknown>;
  sales: ReadonlyMap<string, unknown>;
};

export function inStockFilter(item: SellerProduct, filter: StockFilter, facts: ProductFacts) {
  const left = facts.stock.get(item.id);
  if (filter === "out") return left === 0;
  if (filter === "low") return left !== undefined && left > 0 && left <= LOW_STOCK;
  if (filter === "unpriced") return !facts.prices.has(item.id);
  return facts.sales.has(item.id);
}

export function filterProducts(
  items: SellerProduct[],
  { category, kind, option, stock }: ProductFilters,
  facts: ProductFacts,
) {
  const inCategory = category
    ? items.filter((item) => item.categories?.some(({ id }) => id === category))
    : items;
  // The same groups the row of kinds was made from.
  const keyOf = kind ? kindKeys(inCategory) : undefined;
  return inCategory.filter(
    (item) =>
      (!kind || keyOf?.(item) === kind) &&
      (!option || optionsOf(item).some((label) => plain(label) === option)) &&
      (!stock || inStockFilter(item, stock, facts)),
  );
}

const STOCK_FILTERS: { value: StockFilter; label: string }[] = [
  { value: "out", label: "Agotados" },
  { value: "low", label: `Quedan ${LOW_STOCK} o menos` },
  { value: "unpriced", label: "Sin precio" },
  { value: "sale", label: "Con rebaja" },
];

/**
 * What the sheet offers and its numbers, among the products that pass everything else: with the
 * jeans chosen there are no sizes of pullover (AG-275). What is chosen stays, to be able to remove it.
 */
export function sheetChoices(
  items: SellerProduct[],
  filters: ProductFilters,
  query: string,
  facts: ProductFacts,
  inStatus: (item: SellerProduct) => boolean,
) {
  const among = (without: Partial<ProductFilters>) =>
    searchProducts(filterProducts(items, { ...filters, ...without }, facts), query).filter(
      inStatus,
    );
  const forStock = among({ stock: null });
  const forOptions = among({ option: null });
  const narrowed = Boolean(filters.category || filters.kind || filters.stock || query.trim());
  const options = optionChoices(forOptions, narrowed ? 1 : 2);
  if (filters.option && !options.some(({ value }) => value === filters.option)) {
    const known = optionChoices(items, 1).find(({ value }) => value === filters.option);
    const count = forOptions.filter((item) =>
      optionsOf(item).some((label) => plain(label) === filters.option),
    ).length;
    options.push({ value: filters.option, label: known?.label ?? filters.option, count });
  }
  return {
    options,
    stock: STOCK_FILTERS.map((choice) => ({
      ...choice,
      count: forStock.filter((item) => inStockFilter(item, choice.value, facts)).length,
    })).filter(({ count, value }) => count || value === filters.stock),
  };
}

/** Another category or kind; the size goes when none of its products has it. */
export function chooseGroup(
  items: SellerProduct[],
  filters: ProductFilters,
  group: Pick<ProductFilters, "category" | "kind">,
  facts: ProductFacts,
): ProductFilters {
  const next = { ...filters, ...group };
  return next.option && !filterProducts(items, { ...next, stock: null }, facts).length
    ? { ...next, option: null }
    : next;
}

/** Kept with its history but out of the list (AG-249). */
export const isArchived = (item: SellerProduct) =>
  Boolean(item.metadata?.agestyles_archived_at) && item.status?.toLowerCase() === "draft";

export type ProductSort = "new" | "name" | "price" | "stock";
export const PRODUCT_SORTS: { value: ProductSort; label: string }[] = [
  { value: "new", label: "Más nuevos" },
  { value: "name", label: "Nombre" },
  { value: "price", label: "Precio, de menor a mayor" },
  { value: "stock", label: "Menos unidades" },
];

/** What has no price or units goes last. */
export function sortProducts(
  items: SellerProduct[],
  sort: ProductSort,
  facts: {
    stock: ReadonlyMap<string, number>;
    prices: ReadonlyMap<string, { amount: number }>;
  },
) {
  // Reuse one locale comparator instead of constructing it for every comparison.
  const compareNames = new Intl.Collator("es", { numeric: true }).compare;
  const byName = (a: SellerProduct, b: SellerProduct) => compareNames(a.title ?? "", b.title ?? "");
  const rank = (item: SellerProduct) =>
    (sort === "price" ? facts.prices.get(item.id)?.amount : facts.stock.get(item.id)) ?? Infinity;
  return [...items].sort((a, b) => {
    if (sort === "new")
      return (b.created_at ?? "").localeCompare(a.created_at ?? "") || byName(a, b);
    if (sort === "name") return byName(a, b);
    const [left, right] = [rank(a), rank(b)];
    return left === right ? byName(a, b) : left - right;
  });
}
