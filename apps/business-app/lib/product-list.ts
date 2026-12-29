import type { SellerProduct } from "./product-edit";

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
  const words = plain(query).split(/\s+/).filter(Boolean);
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
    return words.every((word) => text.includes(word));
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
const sizeRank = (label: string) => {
  const at = SIZES.indexOf(label.toUpperCase());
  return at >= 0 ? at : /^\d/.test(label) ? 50 : 100;
};

/** Sizes and colours of the store: letters in their order, then numbers, then the rest. */
export const optionChoices = (items: SellerProduct[]) =>
  tally(items.flatMap((item) => optionsOf(item).map((label) => ({ value: plain(label), label }))))
    .filter(({ count }) => count > 1)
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
  const keyOf = kindKeys(inCategory);
  return inCategory.filter(
    (item) =>
      (!kind || keyOf(item) === kind) &&
      (!option || optionsOf(item).some((label) => plain(label) === option)) &&
      (!stock || inStockFilter(item, stock, facts)),
  );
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
  const byName = (a: SellerProduct, b: SellerProduct) =>
    (a.title ?? "").localeCompare(b.title ?? "", "es", { numeric: true });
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
