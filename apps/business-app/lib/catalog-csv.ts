export type CatalogCsvRow = {
  rowNumber: number;
  productId: string;
  sku: string;
  title: string;
  description: string;
  variantTitle: string;
  /** Only read when preparing a store (AG-223). */
  price: string;
  stock: string;
};

export type CatalogCsvParseResult = {
  rows: CatalogCsvRow[];
  errors: string[];
};

function detectDelimiter(header: string): string {
  const candidates = [";", ",", "\t"];
  const counts = new Map(candidates.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (let index = 0; index < header.length; index += 1) {
    const character = header[index];
    if (character === '"') {
      if (quoted && header[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && counts.has(character)) {
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }
  }
  return candidates.sort((left, right) => counts.get(right)! - counts.get(left)!)[0] ?? ";";
}

function parseCsvRecords(
  source: string,
  delimiter: string,
): { values: string[]; lineNumber: number }[] {
  const records: { values: string[]; lineNumber: number }[] = [];
  let values: string[] = [];
  let value = "";
  let quoted = false;
  let lineNumber = 1;
  let recordLine = 1;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      values.push(value.trim());
      value = "";
    } else if (character === "\n") {
      lineNumber += 1;
      if (quoted) {
        value += "\n";
      } else {
        values.push(value.trim());
        if (values.some((part) => part.length > 0))
          records.push({ values, lineNumber: recordLine });
        values = [];
        value = "";
        recordLine = lineNumber;
      }
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error(`Fila ${recordLine}: hay un campo entre comillas que no se cerró.`);
  values.push(value.trim());
  if (values.some((part) => part.length > 0)) records.push({ values, lineNumber: recordLine });
  return records;
}

function normalizedHeader(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("es-ES")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s-]+/g, "_");
}

type Column = keyof Omit<CatalogCsvRow, "rowNumber">;
const ALIASES: Record<string, Column> = {
  product_id: "productId",
  id_producto: "productId",
  sku: "sku",
  titulo: "title",
  title: "title",
  descripcion: "description",
  description: "description",
  variante: "variantTitle",
  variant_title: "variantTitle",
};
/** The names stores give to the columns of their own lists. */
const PREPARE_ALIASES: Record<string, Column> = {
  sku: "sku",
  codigo: "sku",
  referencia: "sku",
  titulo: "title",
  nombre: "title",
  producto: "title",
  articulo: "title",
  descripcion: "description",
  variante: "variantTitle",
  talla: "variantTitle",
  precio: "price",
  precio_usd: "price",
  precio_cup: "price",
  existencias: "stock",
  cantidad: "stock",
  stock: "stock",
};

/**
 * `prepare`: a store's list read by the administration (AG-223). It needs a name, not a SKU, and
 * may bring price and stock.
 */
export function parseCatalogCsv(input: string, prepare = false): CatalogCsvParseResult {
  const source = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstHeader = source.split("\n").find((line) => line.trim().length > 0);
  if (!firstHeader) return { rows: [], errors: ["Pega el contenido del CSV antes de continuar."] };
  const delimiter = detectDelimiter(firstHeader);
  let records: { values: string[]; lineNumber: number }[];
  try {
    records = parseCsvRecords(source, delimiter);
  } catch (error) {
    return {
      rows: [],
      errors: [error instanceof Error ? error.message : "No se pudo leer el CSV."],
    };
  }
  const headers = records[0]?.values.map(normalizedHeader) ?? [];

  const aliases = prepare ? PREPARE_ALIASES : ALIASES;
  const columns = headers.map((header): Column | undefined => aliases[header]);
  const recognizedHeaders = columns.filter((column): column is Column => Boolean(column));
  if (new Set(recognizedHeaders).size !== recognizedHeaders.length) {
    return { rows: [], errors: ["El CSV contiene encabezados duplicados."] };
  }
  if (prepare && !columns.includes("title")) {
    return {
      rows: [],
      errors: ["La primera fila debe llevar los encabezados, con una columna «nombre»."],
    };
  }
  if (!prepare && !columns.includes("sku") && !columns.includes("productId")) {
    return {
      rows: [],
      errors: [
        "El encabezado debe incluir una columna SKU o product_id para identificar cada producto.",
      ],
    };
  }

  const rows: CatalogCsvRow[] = [];
  const errors: string[] = [];
  const seenKeys = new Set<string>();
  for (const record of records.slice(1)) {
    const rowNumber = record.lineNumber;
    const values = record.values;
    if (values.length !== columns.length) {
      errors.push(
        `Fila ${rowNumber}: hay ${values.length} valores y se esperaban ${columns.length}.`,
      );
      continue;
    }

    const row: CatalogCsvRow = {
      rowNumber,
      productId: "",
      sku: "",
      title: "",
      description: "",
      variantTitle: "",
      price: "",
      stock: "",
    };
    values.forEach((value, columnIndex) => {
      const key = columns[columnIndex];
      if (key) row[key] = value;
    });

    if (prepare && !row.title) {
      errors.push(`Fila ${rowNumber}: falta el nombre.`);
      continue;
    }
    if (!prepare && !row.productId && !row.sku) {
      errors.push(`Fila ${rowNumber}: indica product_id o SKU.`);
      continue;
    }
    const key = row.productId
      ? `id:${row.productId}`
      : row.sku
        ? `sku:${row.sku.toLocaleLowerCase("es-ES")}`
        : `title:${row.title}|${row.variantTitle}`.toLocaleLowerCase("es-ES");
    if (seenKeys.has(key)) {
      errors.push(`Fila ${rowNumber}: el identificador aparece más de una vez en el CSV.`);
      continue;
    }
    seenKeys.add(key);
    rows.push(row);
  }

  if (!rows.length && !errors.length) errors.push("El CSV no contiene filas de productos.");
  return { rows, errors };
}

/**
 * A price as people write it: «1.250,50», «$12», «12 USD». Null when empty. «1.250» may be one
 * thousand or one and a quarter, so it is refused instead of guessed.
 */
export function parsePrice(raw: string): number | null | "invalid" {
  const text = raw.replace(/\s|\$|usd|cup|mn/gi, "");
  if (!text) return null;
  if (!/^\d[\d.,]*$/.test(text)) return "invalid";
  const decimal = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  const digits = decimal < 0 ? 0 : text.length - decimal - 1;
  const separators = text.replace(/\d/g, "");
  if (digits === 3 && separators.length === 1 && !text.startsWith("0")) return "invalid";
  // The same separator twice only groups thousands: «1.250.000».
  const thousands = separators.length > 1 && new Set(separators).size === 1;
  if (thousands && !/^\d{1,3}([.,]\d{3})+$/.test(text)) return "invalid";
  const value =
    decimal < 0 || thousands
      ? Number(text.replace(/[.,]/g, ""))
      : Number(`${text.slice(0, decimal).replace(/[.,]/g, "")}.${text.slice(decimal + 1)}`);
  const rounded = Math.round(value * 100) / 100;
  return Number.isFinite(rounded) && rounded > 0 ? rounded : "invalid";
}

/** Whole units, or null when empty. */
export function parseStock(raw: string): number | null | "invalid" {
  const text = raw.trim().replace(/[.,]0+$/, "");
  if (!text) return null;
  const value = Number(text);
  return /^\d+$/.test(text) && value <= 100_000 ? value : "invalid";
}

export type PrepareRow = {
  rowNumber: number;
  sku: string;
  title: string;
  description: string;
  variant: string;
  price: number | null;
  stock: number | null;
};

/** The rows of a store's list ready to create, or what has to be corrected in the file. */
export function parsePrepareCsv(input: string): { rows: PrepareRow[]; errors: string[] } {
  const { rows, errors } = parseCatalogCsv(input, true);
  const problems = [...errors];
  const ready = rows.map(({ rowNumber, sku, title, description, variantTitle, ...row }) => {
    const price = parsePrice(row.price);
    const stock = parseStock(row.stock);
    if (price === "invalid")
      problems.push(`Fila ${rowNumber}: no se entiende el precio «${row.price}». Escribe 1250,50.`);
    if (stock === "invalid")
      problems.push(
        `Fila ${rowNumber}: las existencias «${row.stock}» deben ser un número entero.`,
      );
    if (title.length > 200) problems.push(`Fila ${rowNumber}: el nombre pasa de 200 caracteres.`);
    if (sku.length > 100) problems.push(`Fila ${rowNumber}: el SKU pasa de 100 caracteres.`);
    if (variantTitle.length > 200)
      problems.push(`Fila ${rowNumber}: la variante pasa de 200 caracteres.`);
    if (description.length > 5000)
      problems.push(`Fila ${rowNumber}: la descripción pasa de 5.000 caracteres.`);
    return {
      rowNumber,
      sku,
      title,
      description,
      variant: variantTitle,
      price: price === "invalid" ? null : price,
      stock: stock === "invalid" ? null : stock,
    };
  });
  return { rows: ready, errors: problems };
}

/** What «Leer con IA» answers (AG-228). */
export type CatalogReading = {
  rows: {
    sku: string;
    titulo: string;
    descripcion: string;
    variante: string;
    precio: number | null;
    moneda: string | null;
    aviso: string;
  }[];
  truncated: boolean;
};

/**
 * The rows read by AI, ready to check. One preparation has one currency: the most common one, and
 * a price printed in another is left out with a notice instead of being taken for it.
 */
export function readingRows(reading: CatalogReading, fallback: "usd" | "cup") {
  const priced = (code: string) =>
    reading.rows.filter(({ precio, moneda }) => precio !== null && moneda === code).length;
  const [usd, cup] = [priced("USD"), priced("CUP")];
  const currency = usd === cup ? fallback : usd > cup ? "usd" : "cup";
  const warnings = new Map<number, string>();
  const rows = reading.rows.map((row, index): PrepareRow => {
    const rowNumber = index + 1;
    const other = row.precio !== null && !!row.moneda && row.moneda.toLowerCase() !== currency;
    const notice = [
      row.aviso,
      other ? `Su precio está en otra moneda: ${row.precio} ${row.moneda}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (notice) warnings.set(rowNumber, notice);
    return {
      rowNumber,
      sku: row.sku,
      title: row.titulo,
      description: row.descripcion,
      variant: row.variante,
      price: other ? null : row.precio,
      stock: null,
    };
  });
  return { rows, warnings, currency: currency as "usd" | "cup" };
}

/** Small groups that fit the size and the time of one request. */
export function prepareBatches<T>(rows: readonly T[], maxRows = 10, maxBytes = 48_000): T[][] {
  const batches: T[][] = [];
  let size = 0;
  for (const row of rows) {
    // Three bytes per character is the most a UTF-16 unit takes in UTF-8.
    const bytes = JSON.stringify(row).length * 3;
    const last = batches.at(-1);
    if (!last || last.length >= maxRows || size + bytes > maxBytes) {
      batches.push([row]);
      size = bytes;
    } else {
      last.push(row);
      size += bytes;
    }
  }
  return batches;
}
