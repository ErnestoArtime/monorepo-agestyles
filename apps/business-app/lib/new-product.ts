import { saleProblem } from "./product-edit";

/** Sizes, colours, price and stock of «Nuevo producto» (AG-250). */
export type SaleText = { price: string; stock: string };
export type VariantForm = {
  sizes: string[];
  colors: string[];
  /** Combinations the store does not have, by their title. */
  removed: string[];
  samePrice: boolean;
  /** The price of all of them, or of the only one. */
  price: string;
  /** What was typed for each combination, by its title. */
  sales: Record<string, SaleText>;
};
export type NewVariant = { title: string; size?: string; color?: string };

export const MAX_NEW_VARIANTS = 60;
/** Key of the stock of a product without sizes or colours. */
export const ONLY = "";
export const EMPTY_FORM: VariantForm = {
  sizes: [],
  colors: [],
  removed: [],
  samePrice: true,
  price: "",
  sales: {},
};

/** Every size with every colour: «M / Azul», «M» or «Azul». Empty without sizes or colours. */
export function combinations({ sizes, colors }: Pick<VariantForm, "sizes" | "colors">) {
  if (!sizes.length && !colors.length) return [];
  return (sizes.length ? sizes : [undefined]).flatMap((size) =>
    (colors.length ? colors : [undefined]).map((color): NewVariant => ({
      title: [size, color].filter(Boolean).join(" / "),
      ...(size ? { size } : {}),
      ...(color ? { color } : {}),
    })),
  );
}

export const keptVariants = (form: VariantForm) =>
  combinations(form).filter(({ title }) => !form.removed.includes(title));

const priceOf = (form: VariantForm, title: string) =>
  title === ONLY || form.samePrice ? form.price : (form.sales[title]?.price ?? "");
const toNumber = (text: string) => Number(text.trim().replace(",", "."));

/** The typed prices by variant, with the server's shape. */
export function saleRows(form: VariantForm, onlyTitle: string) {
  const kept = combinations(form).length ? keptVariants(form) : [{ title: ONLY }];
  return kept.flatMap(({ title }) => {
    const price = priceOf(form, title).trim();
    const stock = form.sales[title]?.stock.trim() ?? "";
    return price
      ? [
          {
            title: title || onlyTitle,
            price: toNumber(price),
            ...(stock ? { stock: toNumber(stock) } : {}),
          },
        ]
      : [];
  });
}

/** Where a mistake is: the price of all (`price:`), one variant's (`stock:M / Azul`) or the lists. */
export type VariantIssue = { field: string; message: string };
export const saleField = (kind: "price" | "stock", title: string) => `${kind}:${title}`;

/** What has to be corrected before creating it, in the order of the form. The price may wait. */
export function variantIssues(form: VariantForm): VariantIssue[] {
  const all = combinations(form);
  const kept = keptVariants(form);
  if (all.length && !kept.length)
    return [{ field: "", message: "Deja al menos una talla o un color." }];
  if (kept.length > MAX_NEW_VARIANTS)
    return [
      {
        field: "",
        message: `Son ${kept.length} variantes y el máximo es ${MAX_NEW_VARIANTS}. Quita tallas o colores.`,
      },
    ];
  const issues = new Map<string, string>();
  const note = (field: string, message: string | null) => {
    if (message && !issues.has(field)) issues.set(field, message);
  };
  for (const { title } of all.length ? kept : [{ title: ONLY }]) {
    const price = priceOf(form, title).trim();
    const stock = form.sales[title]?.stock.trim() ?? "";
    // With one price for all, its mistakes belong to that one field.
    const shared = title === ONLY || form.samePrice;
    const field = saleField("price", shared ? ONLY : title);
    if (price) note(field, saleProblem([{ variant_id: title, price: toNumber(price) }]));
    else if (stock)
      note(
        field,
        title ? `Escribe también el precio de «${title}».` : "Escribe también el precio.",
      );
    if (stock)
      note(
        saleField("stock", title),
        saleProblem([{ variant_id: title, price: 1, stock: toNumber(stock) }]),
      );
  }
  return [...issues].map(([field, message]) => ({ field, message }));
}

const skuPart = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, "-");

export function variantBody(
  form: VariantForm,
  {
    sku,
    onlyTitle,
    sizeName,
    colorName,
  }: Record<"sku" | "onlyTitle" | "sizeName" | "colorName", string>,
) {
  const kept = keptVariants(form);
  if (!combinations(form).length)
    return [{ title: onlyTitle, ...(sku.trim() ? { sku: sku.trim() } : {}) }];
  return kept.map(({ title, size, color }) => ({
    title,
    options: { ...(size ? { [sizeName]: size } : {}), ...(color ? { [colorName]: color } : {}) },
    ...(sku.trim()
      ? {
          sku: [sku.trim(), size, color]
            .flatMap((part) => (part ? [skuPart(part)] : []))
            .join("-")
            .toUpperCase(),
        }
      : {}),
  }));
}

type Source = {
  variants: {
    id: string;
    title?: string;
    options?: { value: string; option?: { title?: string | null } | null }[] | null;
  }[];
  prices: { variant_id: string; price: number | null }[];
};

/**
 * The form of a copy («Duplicar»): the same sizes, colours and prices, without units or SKU.
 * `lost`: it had options that the shared lists do not offer.
 */
export function copyForm(
  { variants, prices }: Source,
  lists: { id: string; values: string[] }[],
  offered: string[],
): { form: VariantForm; sizeListId: string | null; onlyTitle: string; lost: boolean } {
  const rows = variants.map((variant) => {
    const own = (variant.options ?? []).filter(({ option }) => option?.title !== "__default__");
    const color = own.find(({ option }) => /^colou?r$/i.test(option?.title ?? ""))?.value;
    const size = own.find(({ option }) => /^(talla|size)/i.test(option?.title ?? ""))?.value;
    const price = prices.find((row) => row.variant_id === variant.id)?.price ?? null;
    return {
      color,
      size,
      price,
      other: own.length > Number(!!color) + Number(!!size),
      title: variant.title ?? "",
    };
  });
  const unique = (key: "size" | "color") => [
    ...new Set(rows.flatMap((row) => (row[key] ? [row[key]] : []))),
  ];
  const sizes = unique("size");
  const list = sizes.length
    ? lists.find(({ values }) => sizes.every((size) => values.includes(size)))
    : undefined;
  const colors = unique("color").filter((color) => offered.includes(color));
  const lost =
    rows.some(({ other }) => other) ||
    (sizes.length > 0 && !list) ||
    colors.length < unique("color").length;
  const base = {
    ...EMPTY_FORM,
    sizes: list ? list.values.filter((value) => sizes.includes(value)) : [],
    colors,
  };
  const text = (price: number | null) => (price === null ? "" : String(price).replace(".", ","));
  const titled = new Map(
    rows.map(({ size, color, price }) => [
      [list ? size : undefined, color && colors.includes(color) ? color : undefined]
        .filter(Boolean)
        .join(" / "),
      text(price),
    ]),
  );
  const amounts = new Set(rows.map(({ price }) => price));
  const samePrice = amounts.size <= 1;
  return {
    form: {
      ...base,
      removed: combinations(base)
        .map(({ title }) => title)
        .filter((title) => !titled.has(title)),
      samePrice,
      price: samePrice || !combinations(base).length ? text(rows[0]?.price ?? null) : "",
      sales: samePrice
        ? {}
        : Object.fromEntries([...titled].map(([title, price]) => [title, { price, stock: "" }])),
    },
    sizeListId: list?.id ?? null,
    onlyTitle:
      rows.length === 1 &&
      !/^(default( variant)?|única)$/i.test(rows[0].title) &&
      !combinations(base).length
        ? rows[0].title
        : "",
    lost,
  };
}
