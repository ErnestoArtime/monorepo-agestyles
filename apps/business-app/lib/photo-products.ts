import { saleProblem } from "./product-edit";

/** Rules of «Productos desde fotos» (AG-228): one row per product, each with its photos. */
export const MAX_BATCH_PHOTOS = 10;

export type RowPhoto = { uri: string; url: string };
export type PhotoRow = {
  /** Also marks the creation, so a second tap or a retry does not create it twice. */
  id: string;
  photos: RowPhoto[];
  state: "waiting" | "reading" | "ready" | "failed" | "creating" | "created";
  error: string;
  title: string;
  description: string;
  categoryId: string | null;
  price: string;
  stock: string;
  include: boolean;
  look: string;
  review: { rule: string; detail: string }[];
  /** The store said it is a different product: joining is not proposed again. */
  apart?: boolean;
  /** The rows it was joined from, to separate them again. */
  joined?: PhotoRow[];
};

export function photoRow(id: string, uri: string): PhotoRow {
  return {
    id,
    photos: [{ uri, url: "" }],
    state: "waiting",
    error: "",
    title: "",
    description: "",
    categoryId: null,
    price: "",
    stock: "",
    include: true,
    look: "",
    review: [],
  };
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .split(/[^a-z0-9]+/)
      .filter(
        (word) => word.length > 2 && !["con", "del", "las", "los", "para", "una"].includes(word),
      )
      // «blanca», «blancos» and «blanco» are the same word here.
      .map((word) => word.replace(/(?:[oa]s?|es|s)$/, "")),
  );

/** Whether two photos look like the same object, from what the AI saw in each one. */
export function looksAlike(a: PhotoRow, b: PhotoRow): boolean {
  if (a.categoryId && b.categoryId && a.categoryId !== b.categoryId) return false;
  const [one, other] = [words(a.look), words(b.look)];
  if (one.size < 2 || other.size < 2) return false;
  const shared = [...one].filter((word) => other.has(word)).length;
  return shared / (one.size + other.size - shared) >= 0.6;
}

/** The earlier row this one could be another photo of, or null. */
export function joinCandidate(rows: PhotoRow[], row: PhotoRow, photoLimit: number) {
  if (row.state !== "ready" || row.apart) return null;
  return (
    rows
      .slice(0, rows.indexOf(row))
      .find(
        (other) =>
          other.state === "ready" &&
          other.photos.length + row.photos.length <= photoLimit &&
          looksAlike(other, row),
      ) ?? null
  );
}

export function joinRows(rows: PhotoRow[], fromId: string, intoId: string): PhotoRow[] {
  const from = rows.find(({ id }) => id === fromId);
  if (!from) return rows;
  return rows
    .filter(({ id }) => id !== fromId)
    .map((row) =>
      row.id === intoId
        ? {
            ...row,
            photos: [...row.photos, ...from.photos],
            joined: [...(row.joined ?? []), from],
          }
        : row,
    );
}

/** Undoes every join of a row: what was corrected in it stays, the others come back after it. */
export function separateRow(rows: PhotoRow[], id: string): PhotoRow[] {
  return rows.flatMap((row) => {
    if (row.id !== id || !row.joined) return [row];
    const others = row.joined.map((other) => ({ ...other, apart: true }));
    const moved = new Set(others.flatMap(({ photos }) => photos.map(({ uri }) => uri)));
    return [
      { ...row, photos: row.photos.filter(({ uri }) => !moved.has(uri)), joined: undefined },
      ...others,
    ];
  });
}

const toNumber = (text: string) => Number(text.trim().replace(",", "."));

/** Price and stock as the API expects them; undefined while there is no price. */
function sale({ price, stock }: PhotoRow) {
  if (!price.trim()) return undefined;
  return { price: toNumber(price), ...(stock.trim() ? { stock: toNumber(stock) } : {}) };
}

/** What is missing in a row to create it, or null. The price may wait: it is only a draft. */
export function rowProblem(row: PhotoRow): string | null {
  if (!row.title.trim()) return "Escribe el nombre.";
  if (!row.photos.every(({ url }) => url)) return "La foto no se ha subido: pulsa «Reintentar».";
  const own = sale(row);
  if (!own) return row.stock.trim() ? "Escribe también el precio." : null;
  return saleProblem([{ variant_id: row.id, ...own }]);
}

/** The draft of a row for `POST /vendor/agestyles/products`. */
export function draftBody(row: PhotoRow) {
  const own = sale(row);
  return {
    request_id: row.id,
    draft: true,
    title: row.title.trim(),
    ...(row.description.trim() ? { description: row.description.trim() } : {}),
    images: row.photos.map(({ url }) => ({ url })),
    thumbnail: row.photos[0]!.url,
    ...(row.categoryId ? { categories: [{ id: row.categoryId }] } : {}),
    variants: [{ title: "Única" }],
    ...(own ? { sale: own } : {}),
  };
}
