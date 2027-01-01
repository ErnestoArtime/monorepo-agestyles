import { parsePrice, parseStock, readCsvTable } from "./catalog-csv";
import type { StoreOffer } from "./offer-skus";
import { plain } from "./product-list";

/**
 * The store's own import and export (AG-250). One row per variant: the rows of the same product
 * share its product_id, or its name when it is new. The export writes these same columns.
 */
export const MAX_IMPORT_ROWS = 500;
export const EXPORT_COLUMNS = [
  "product_id",
  "sku",
  "titulo",
  "descripcion",
  "variante",
  "talla",
  "color",
  "precio",
  "existencias",
] as const;
export const CSV_TEMPLATE = [
  "sku;titulo;descripcion;talla;color;precio;existencias",
  "CAMISA-S-AZUL;Camisa de lino;Camisa de manga corta;S;Azul;12,50;3",
  "CAMISA-M-AZUL;Camisa de lino;;M;Azul;12,50;5",
  "GORRA-001;Gorra negra;Visera curva;;;6;10",
].join("\n");

type Column =
  "productId" | "sku" | "title" | "description" | "variant" | "size" | "color" | "price" | "stock";
const ALIASES: Record<string, Column> = {
  product_id: "productId",
  id_producto: "productId",
  sku: "sku",
  codigo: "sku",
  referencia: "sku",
  titulo: "title",
  title: "title",
  nombre: "title",
  producto: "title",
  articulo: "title",
  descripcion: "description",
  description: "description",
  variante: "variant",
  variant_title: "variant",
  talla: "size",
  color: "color",
  precio: "price",
  precio_usd: "price",
  "precio_(usd)": "price",
  existencias: "stock",
  cantidad: "stock",
  stock: "stock",
  unidades: "stock",
};

export type StoreRow = Omit<Record<Column, string>, "price" | "stock"> & {
  rowNumber: number;
  price: number | null;
  stock: number | null;
};

export function parseStoreCsv(input: string): {
  rows: StoreRow[];
  errors: string[];
  /** Columns of the file that are not used, as they were written. */
  ignored: string[];
} {
  const table = readCsvTable(input);
  if ("error" in table) return { rows: [], errors: [table.error], ignored: [] };
  const seen = new Set<Column>();
  const columns = table.headers.map((header) => {
    const column = ALIASES[header];
    if (!column || seen.has(column)) return undefined;
    seen.add(column);
    return column;
  });
  const ignored = table.titles.filter((title, index) => title && !columns[index]);
  if (!["productId", "sku", "title"].some((column) => seen.has(column as Column)))
    return {
      rows: [],
      errors: ["La primera fila debe llevar los encabezados, con «titulo», «sku» o «product_id»."],
      ignored,
    };
  const rows: StoreRow[] = [];
  const errors: string[] = [];
  for (const { values, lineNumber: rowNumber } of table.records) {
    if (values.length !== columns.length) {
      errors.push(
        `Fila ${rowNumber}: hay ${values.length} valores y se esperaban ${columns.length}.`,
      );
      continue;
    }
    const text = Object.fromEntries(
      columns.flatMap((column, index) => (column ? [[column, values[index]]] : [])),
    ) as Partial<Record<Column, string>>;
    const value = (column: Column) => text[column] ?? "";
    const price = parsePrice(value("price"));
    const stock = parseStock(value("stock"));
    if (!value("productId") && !value("sku") && !value("title"))
      errors.push(`Fila ${rowNumber}: escribe el título, el SKU o el product_id.`);
    if (price === "invalid" || (price !== null && price > 1_000_000))
      errors.push(
        `Fila ${rowNumber}: no se entiende el precio «${value("price")}». Escribe 12,50.`,
      );
    if (stock === "invalid")
      errors.push(
        `Fila ${rowNumber}: las existencias «${value("stock")}» deben ser un número entero.`,
      );
    if (value("title").length > 200) errors.push(`Fila ${rowNumber}: el título es muy largo.`);
    if (value("sku").length > 100) errors.push(`Fila ${rowNumber}: el SKU es muy largo.`);
    if (value("description").length > 5000)
      errors.push(`Fila ${rowNumber}: la descripción pasa de 5.000 caracteres.`);
    rows.push({
      rowNumber,
      productId: value("productId"),
      sku: value("sku"),
      title: value("title"),
      description: value("description"),
      variant: value("variant"),
      size: value("size"),
      color: value("color"),
      price: price === "invalid" ? null : price,
      stock: stock === "invalid" ? null : stock,
    });
  }
  if (!rows.length && !errors.length) errors.push("El archivo no tiene filas de productos.");
  if (rows.length > MAX_IMPORT_ROWS)
    errors.push(`El archivo tiene más de ${MAX_IMPORT_ROWS} filas. Divídelo en varios.`);
  return { rows, errors, ignored };
}

export type CsvVariant = {
  id: string;
  title?: string;
  sku?: string | null;
  options?: { value: string; option?: { title?: string | null } | null }[] | null;
};
export type CsvProduct = {
  id: string;
  title?: string;
  description?: string | null;
  variants?: CsvVariant[];
};
export type NewCsvProduct = {
  kind: "create";
  rows: number[];
  title: string;
  description: string;
  sizeListId: string | null;
  sizeName: string;
  sizes: string[];
  colors: string[];
  variants: {
    title: string;
    size: string;
    color: string;
    sku: string;
    price: number | null;
    stock: number | null;
  }[];
};
export type CsvUpdate = {
  kind: "update";
  rows: number[];
  id: string;
  title: string;
  body: {
    title?: string;
    description?: string;
    variants?: { update: { id: string; title: string }[] };
    sale?: { variant_id: string; price: number; stock?: number }[];
  };
  /** Units to leave for sale, of the variants that already have inventory. */
  stock: { variant_id: string; units: number }[];
  /** What changes, in words. */
  changes: string[];
};
export type CsvPlan = NewCsvProduct | CsvUpdate;

const same = (a: string, b: string) => plain(a) === plain(b);
const optionOf = (variant: CsvVariant, name: RegExp) =>
  variant.options?.find(({ option }) => name.test(option?.title ?? ""))?.value ?? "";
const sizeOf = (variant: CsvVariant) => optionOf(variant, /^talla/i);
const colorOf = (variant: CsvVariant) => optionOf(variant, /^colou?r$/i);
/** Shown to somebody, unlike the cells of the file. */
const usd = (price: number) => `${price.toFixed(2).replace(".", ",")} USD`;
const priceText = (price: number) => String(price).replace(".", ",");

/** Turns the rows into products to create or correct; `errors` stop the whole import. */
export function planImport(
  rows: StoreRow[],
  store: {
    products: CsvProduct[];
    offers: StoreOffer[];
    sizeLists: { id: string; name: string; values: string[] }[];
    colors: string[];
    canPrice: boolean;
    canStock: boolean;
  },
): { plans: CsvPlan[]; errors: string[] } {
  const errors: string[] = [];
  const offers = new Map(store.offers.map((offer) => [offer.variant_id, offer]));
  const skuOf = (variant: CsvVariant) => variant.sku || offers.get(variant.id)?.sku || "";
  const bySku = new Map<string, { product: CsvProduct; variant: CsvVariant }[]>();
  for (const product of store.products)
    for (const variant of product.variants ?? []) {
      const sku = plain(skuOf(variant));
      if (sku) bySku.set(sku, [...(bySku.get(sku) ?? []), { product, variant }]);
    }

  const known = new Map<string, { product: CsvProduct; rows: StoreRow[] }>();
  const fresh = new Map<string, StoreRow[]>();
  const usedSkus = new Set<string>();
  for (const row of rows) {
    const fail = (message: string) => errors.push(`Fila ${row.rowNumber}: ${message}`);
    if (row.sku) {
      if (usedSkus.has(plain(row.sku))) {
        fail(`el SKU «${row.sku}» aparece más de una vez.`);
        continue;
      }
      usedSkus.add(plain(row.sku));
    }
    const found = bySku.get(plain(row.sku)) ?? [];
    let product: CsvProduct | undefined;
    if (row.productId) {
      product = store.products.find(({ id }) => id === row.productId);
      if (!product) {
        fail("el product_id no es de esta tienda o ya no existe.");
        continue;
      }
    } else if (row.sku && found.length > 1) {
      fail("el SKU está en más de un producto: indica el product_id.");
      continue;
    } else {
      product = found[0]?.product;
      // Without a SKU the name is all there is: importing a file again must not create it twice.
      const named = store.products.filter(({ title }) => same(title ?? "", row.title));
      if (!product && !row.sku && row.title && named.length === 1) product = named[0];
    }
    if (product) {
      const group = known.get(product.id) ?? { product, rows: [] };
      group.rows.push(row);
      known.set(product.id, group);
    } else if (!row.title) fail("para crear un producto hace falta el título.");
    else fresh.set(plain(row.title), [...(fresh.get(plain(row.title)) ?? []), row]);
  }

  const plans: CsvPlan[] = [];
  for (const group of fresh.values()) {
    const [{ rowNumber, title }] = group;
    const fail = (message: string) => errors.push(`Fila ${rowNumber}: ${message}`);
    if (store.products.some((product) => same(product.title ?? "", title))) {
      fail(
        `ya tienes un producto llamado «${title}». Para corregirlo, indica su SKU o product_id.`,
      );
      continue;
    }
    const sizes = [...new Set(group.flatMap(({ size }) => (size ? [size] : [])))];
    const colors = [...new Set(group.flatMap(({ color }) => (color ? [color] : [])))];
    if (group.length > 1 && !sizes.length && !colors.length) {
      fail(`«${title}» aparece varias veces: pon la talla o el color de cada fila.`);
      continue;
    }
    const gap = group.find((row) => (sizes.length && !row.size) || (colors.length && !row.color));
    if (gap) {
      errors.push(
        `Fila ${gap.rowNumber}: falta ${sizes.length && !gap.size ? "la talla" : "el color"}, que sí tienen las otras filas de «${title}».`,
      );
      continue;
    }
    const list = sizes.length
      ? store.sizeLists.find(({ values }) =>
          sizes.every((size) => values.some((value) => same(value, size))),
        )
      : undefined;
    if (sizes.length && !list) {
      fail(
        `las tallas de «${title}» (${sizes.join(", ")}) no están juntas en ninguna lista de tallas.`,
      );
      continue;
    }
    const unknown = colors.find((color) => !store.colors.some((value) => same(value, color)));
    if (unknown) {
      fail(`el color «${unknown}» no está en la lista. Colores: ${store.colors.join(", ")}.`);
      continue;
    }
    const listed = (values: string[] | undefined, text: string) =>
      values?.find((value) => same(value, text)) ?? "";
    const variants = group.map((row) => {
      const size = listed(list?.values, row.size);
      const color = listed(store.colors, row.color);
      return {
        title: [size, color].filter(Boolean).join(" / ") || row.variant || "Única",
        size,
        color,
        sku: row.sku,
        price: store.canPrice ? row.price : null,
        stock: store.canPrice ? row.stock : null,
      };
    });
    const names = variants.map((variant) => variant.title);
    const repeated = names.find((name, index) => names.indexOf(name) !== index);
    if (repeated) {
      fail(`«${title}» tiene dos veces «${repeated}».`);
      continue;
    }
    const bare = group.find((row) => row.stock !== null && row.price === null && store.canPrice);
    if (bare) {
      errors.push(`Fila ${bare.rowNumber}: para poner existencias hace falta también el precio.`);
      continue;
    }
    plans.push({
      kind: "create",
      rows: group.map((row) => row.rowNumber),
      title,
      description: group.find((row) => row.description)?.description ?? "",
      sizeListId: list?.id ?? null,
      sizeName: list?.name ?? "",
      sizes: [...new Set(variants.flatMap(({ size }) => (size ? [size] : [])))],
      colors: [...new Set(variants.flatMap(({ color }) => (color ? [color] : [])))],
      variants,
    });
  }

  for (const { product, rows: group } of known.values()) {
    const variants = product.variants ?? [];
    const plan: CsvUpdate = {
      kind: "update",
      rows: group.map((row) => row.rowNumber),
      id: product.id,
      title: product.title ?? "Producto",
      body: {},
      stock: [],
      changes: [],
    };
    const titles = [...new Set(group.flatMap(({ title }) => (title ? [title] : [])))];
    if (titles.length > 1) {
      errors.push(`Fila ${group[1].rowNumber}: «${plan.title}» tiene dos títulos distintos.`);
      continue;
    }
    if (titles[0] && titles[0] !== product.title) {
      plan.body.title = titles[0];
      plan.changes.push(`título «${titles[0]}»`);
    }
    const description = group.find((row) => row.description)?.description;
    if (description && description !== (product.description ?? "")) {
      plan.body.description = description;
      plan.changes.push("descripción");
    }
    const used = new Set<string>();
    for (const row of group) {
      const fail = (message: string) => errors.push(`Fila ${row.rowNumber}: ${message}`);
      const own = row.sku
        ? variants.filter((variant) => same(skuOf(variant), row.sku))
        : row.size || row.color
          ? variants.filter(
              (variant) =>
                (!row.size || same(sizeOf(variant), row.size)) &&
                (!row.color || same(colorOf(variant), row.color)),
            )
          : row.variant && variants.length > 1
            ? variants.filter((variant) => same(variant.title ?? "", row.variant))
            : variants;
      const wantsVariant =
        row.sku || row.size || row.color || row.price !== null || row.stock !== null;
      if (own.length !== 1) {
        if (!wantsVariant) continue;
        fail(
          own.length
            ? `«${plan.title}» tiene varias tallas o colores: indica cuál es, o su SKU.`
            : `esa variante no está en «${plan.title}». Añádela desde su ficha.`,
        );
        continue;
      }
      const [variant] = own;
      if (used.has(variant.id)) {
        fail(`«${variant.title ?? plan.title}» aparece dos veces.`);
        continue;
      }
      used.add(variant.id);
      const real = (variant.options ?? []).filter(({ option }) => option?.title !== "__default__");
      // The size or colour that is sold only changes on the sheet; here it would be just a label.
      if (
        (row.size && !same(sizeOf(variant), row.size)) ||
        (row.color && !same(colorOf(variant), row.color))
      ) {
        fail("la talla o el color no coinciden con ese SKU. Cámbialos desde su ficha.");
        continue;
      }
      if (row.variant && !real.length && row.variant !== (variant.title ?? "")) {
        plan.body.variants = {
          update: [...(plan.body.variants?.update ?? []), { id: variant.id, title: row.variant }],
        };
        plan.changes.push(`variante «${row.variant}»`);
      }
      const offer = offers.get(variant.id);
      const name = variants.length > 1 ? `${variant.title}: ` : "";
      const price = store.canPrice ? row.price : null;
      if (price !== null && price !== (offer?.price ?? null)) {
        plan.body.sale = [...(plan.body.sale ?? []), { variant_id: variant.id, price }];
        plan.changes.push(
          offer?.price != null
            ? `${name}de ${usd(offer.price)} a ${usd(price)}`
            : `${name}${usd(price)}`,
        );
      }
      if (row.stock === null || row.stock === (offer?.available ?? null)) continue;
      if (offer?.available == null) {
        // First units: they are written with the price, which may be the one it has.
        const amount = price ?? offer?.price ?? null;
        if (!store.canPrice) continue;
        if (amount === null) {
          fail("para poner existencias hace falta también el precio.");
          continue;
        }
        plan.body.sale = [
          ...(plan.body.sale ?? []).filter(({ variant_id }) => variant_id !== variant.id),
          { variant_id: variant.id, price: amount, stock: row.stock },
        ];
      } else if (store.canStock) plan.stock.push({ variant_id: variant.id, units: row.stock });
      else continue;
      plan.changes.push(
        `${name}${offer?.available != null ? `de ${offer.available} a ` : ""}${row.stock} ${row.stock === 1 ? "unidad" : "unidades"}`,
      );
    }
    plans.push(plan);
  }
  return { plans, errors };
}

/** The same product of the same file always has the same mark: importing it again creates nothing. */
export function importMark(plan: NewCsvProduct): string {
  const text = JSON.stringify([plan.title, plan.description, plan.variants]);
  const hash = (seed: number) => {
    let value = seed;
    for (let i = 0; i < text.length; i += 1)
      value = Math.imul(value ^ text.charCodeAt(i), 16777619) >>> 0;
    return value.toString(16).padStart(8, "0");
  };
  return `csv-${hash(2166136261)}${hash(3735928559)}`;
}

/** The body of `POST /vendor/agestyles/products`. */
export function createBody(plan: NewCsvProduct, colorName: string) {
  const sales = plan.variants.flatMap(({ title, price, stock }) =>
    price === null ? [] : [{ title, price, ...(stock ? { stock } : {}) }],
  );
  return {
    request_id: importMark(plan),
    title: plan.title,
    ...(plan.description ? { description: plan.description } : {}),
    ...(plan.colors.length ? { colors: plan.colors } : {}),
    ...(sales.length ? { sales } : {}),
    variants: plan.variants.map(({ title, size, color, sku }) => ({
      title,
      ...(size || color
        ? {
            options: {
              ...(size ? { [plan.sizeName]: size } : {}),
              ...(color ? { [colorName]: color } : {}),
            },
          }
        : {}),
      ...(sku ? { sku } : {}),
    })),
  };
}

const cell = (value: string) => (/[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** The whole catalogue with the columns the import accepts, one row per variant. */
export function exportCsv(products: CsvProduct[], offers: StoreOffer[]): string {
  const byVariant = new Map(offers.map((offer) => [offer.variant_id, offer]));
  const lines = products.flatMap((product) =>
    (product.variants ?? []).map((variant, index) => {
      const offer = byVariant.get(variant.id);
      const [size, color] = [sizeOf(variant), colorOf(variant)];
      return [
        product.id,
        variant.sku || offer?.sku || "",
        product.title ?? "",
        index ? "" : (product.description ?? ""),
        size || color ? "" : (variant.title ?? ""),
        size,
        color,
        offer?.price == null ? "" : priceText(offer.price),
        offer?.available == null ? "" : String(offer.available),
      ]
        .map(cell)
        .join(";");
    }),
  );
  return [EXPORT_COLUMNS.join(";"), ...lines].join("\r\n");
}
