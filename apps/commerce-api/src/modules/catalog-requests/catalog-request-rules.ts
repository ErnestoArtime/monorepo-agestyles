import { MedusaError } from "@medusajs/framework/utils";

/** Pure rules of «Trae tu catálogo» (AG-223): states, limits and which files are accepted. */

/** `draft`: the store is still uploading; the administration does not see it until it is sent. */
export type CatalogStatus =
  "draft" | "received" | "preparing" | "needs_info" | "ready" | "rejected" | "canceled";
export type SentStatus = Exclude<CatalogStatus, "draft">;
export type CatalogCurrency = "usd" | "cup";

/** Sent and not finished yet: the store may answer, add files or cancel. */
export const SENT_OPEN: CatalogStatus[] = ["received", "preparing", "needs_info"];
export const OPEN: CatalogStatus[] = ["draft", ...SENT_OPEN];
/** The administration's turn; with `needs_info` it waits for the store. */
export const WAITING_FOR_ADMIN: CatalogStatus[] = ["received", "preparing"];
const ADMIN_STATUSES: CatalogStatus[] = ["preparing", "needs_info", "ready", "rejected"];

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
export const MAX_LINKS = 10;
export const KEEP_DAYS = 60;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

function text(value: unknown, max: number, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return invalid(`${label}: escribe un texto.`);
  const clean = value.trim();
  if (clean.length > max) invalid(`${label}: hasta ${max} caracteres.`);
  return clean || null;
}

/** Only checked and stored: the server never opens a store's links. */
export function parseLinks(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return invalid("Revisa los enlaces.");
  const links = raw
    .map((value) => (typeof value === "string" ? value.trim() : invalid("Revisa los enlaces.")))
    .filter(Boolean)
    .map((value) => {
      let url: URL | null = null;
      try {
        url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
      } catch {
        // Reported below with the rest of the reasons.
      }
      if (
        !url ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        !url.hostname.includes(".") ||
        url.href.length > 1000
      )
        return invalid(`«${value.slice(0, 80)}» no es un enlace válido. Cópialo completo.`);
      return url.href;
    });
  return [...new Set(links)];
}

export function mergeLinks(current: string[], added: string[]): string[] {
  const links = [...new Set([...current, ...added])];
  if (links.length > MAX_LINKS) invalid(`Puedes enviar hasta ${MAX_LINKS} enlaces.`);
  return links;
}

export function parseRequest(raw: unknown) {
  const body = (raw ?? {}) as Record<string, unknown>;
  if (body.currency !== "usd" && body.currency !== "cup")
    invalid("Indica si los precios están en USD o en CUP.");
  return {
    currency: body.currency as CatalogCurrency,
    note: text(body.note, 1000, "La nota"),
    links: mergeLinks([], parseLinks(body.links)),
  };
}

/** Identifies one write, so a second tap or a retry is recognised. */
const attempt = (value: unknown) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;

export function parseReply(raw: unknown) {
  const body = (raw ?? {}) as Record<string, unknown>;
  return {
    message: text(body.message, 1000, "El mensaje"),
    links: parseLinks(body.links),
    attempt: attempt(body.request_id),
  };
}

export function parseDecision(raw: unknown, current: CatalogStatus) {
  const body = (raw ?? {}) as Record<string, unknown>;
  const message = text(body.message, 1000, "El mensaje");
  const status = (body.status ?? current) as CatalogStatus;
  if (status !== current && !ADMIN_STATUSES.includes(status)) invalid("Ese estado no es válido.");
  const changed = status !== current;
  if (!changed && !message) invalid("Cambia el estado o escribe un mensaje.");
  if (changed && !message && status === "needs_info")
    invalid("Escribe a la tienda qué información falta.");
  if (changed && !message && status === "rejected") invalid("Escribe el motivo del rechazo.");
  return { status, changed, message, attempt: attempt(body.request_id) };
}

export type FileKind = { extension: string; mime: string };

const OFFICE = "application/vnd.openxmlformats-officedocument.";
const startsWith = (bytes: Buffer, signature: number[], at = 0) =>
  signature.every((value, index) => bytes[at + index] === value);

const extensionOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";

/** What a file is by its first bytes; the extension only tells apart what they cannot. */
export function detectFile(bytes: Buffer, name: string): FileKind | null {
  const extension = extensionOf(name);
  if (bytes.subarray(0, 1024).includes("%PDF-"))
    return { extension: "pdf", mime: "application/pdf" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { extension: "jpg", mime: "image/jpeg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { extension: "png", mime: "image/png" };
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")
    return { extension: "webp", mime: "image/webp" };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    // A ZIP may carry an Excel inside, whose names would also be found.
    if (extension !== "zip" && bytes.includes("xl/workbook"))
      return { extension: "xlsx", mime: `${OFFICE}spreadsheetml.sheet` };
    if (extension !== "zip" && bytes.includes("word/document"))
      return { extension: "docx", mime: `${OFFICE}wordprocessingml.document` };
    return { extension: "zip", mime: "application/zip" };
  }
  // The old Office formats share one signature.
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    return extension === "doc"
      ? { extension: "doc", mime: "application/msword" }
      : extension === "xls"
        ? { extension: "xls", mime: "application/vnd.ms-excel" }
        : null;
  const utf16 = startsWith(bytes, [0xff, 0xfe]);
  if (["csv", "tsv", "txt"].includes(extension) && (utf16 || !bytes.includes(0)))
    return { extension, mime: extension === "txt" ? "text/plain" : "text/csv" };
  return null;
}

/** A plain name with the extension its content has. */
export function fileName(raw: unknown, kind: FileKind): string {
  const name = String(typeof raw === "string" ? raw : "")
    .normalize("NFC")
    .split(/[\\/]/)
    .pop()!
    // Control and direction characters could disguise the extension.
    .replace(/[\p{C}"]/gu, "")
    .trim();
  const same =
    extensionOf(name) === kind.extension || (kind.extension === "jpg" && /\.jpeg$/i.test(name));
  if (same && name.length <= 120) return name;
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 110) || "archivo";
  return `${base}.${kind.extension}`;
}

export function checkFile(bytes: Buffer, name: unknown, current: { size: number }[]) {
  if (!bytes.length) invalid("El archivo está vacío.");
  if (bytes.length > MAX_FILE_BYTES) invalid("Cada archivo puede ocupar hasta 10 MB.");
  if (current.length >= MAX_FILES) invalid(`Puedes enviar hasta ${MAX_FILES} archivos.`);
  if (current.reduce((sum, file) => sum + file.size, bytes.length) > MAX_TOTAL_BYTES)
    invalid("Entre todos los archivos puedes enviar hasta 40 MB.");
  const kind = detectFile(bytes, typeof name === "string" ? name : "");
  if (!kind)
    return invalid(
      "Ese archivo no se admite. Envía Excel, CSV, PDF, Word, imágenes JPG, PNG o WebP, o un ZIP.",
    );
  return { name: fileName(name, kind), mime: kind.mime, size: bytes.length };
}

/** Always a download, never a page of our own domain. */
export function attachment(name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
