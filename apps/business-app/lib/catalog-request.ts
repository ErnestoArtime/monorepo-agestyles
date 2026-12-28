import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import type { BadgeTone } from "@agestyles/ui-native";

/** «Trae tu catálogo» (AG-223): shapes and texts shared by the store and the administration. */
export type CatalogStatus =
  "draft" | "received" | "preparing" | "needs_info" | "ready" | "rejected" | "canceled";
export type CatalogCurrency = "usd" | "cup";
export type CatalogFile = { id: string; name: string; mime: string; size: number };
export type CatalogMessage = {
  id: string;
  author: "store" | "admin";
  body: string | null;
  status: CatalogStatus | null;
  created_at: string;
};
export type CatalogRequest = {
  id: string;
  status: CatalogStatus;
  currency: CatalogCurrency;
  note: string | null;
  links: string[];
  sent_at: string | null;
  closed_at: string | null;
  files_deleted_at: string | null;
  files: CatalogFile[];
  messages: CatalogMessage[];
};

export const CATALOG_STATUS: Record<CatalogStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: "Sin enviar", tone: "neutral" },
  received: { label: "Recibida", tone: "warning" },
  preparing: { label: "En preparación", tone: "warning" },
  needs_info: { label: "Falta información", tone: "error" },
  ready: { label: "Lista", tone: "success" },
  rejected: { label: "Rechazada", tone: "error" },
  canceled: { label: "Cancelada", tone: "neutral" },
};
export const isOpen = ({ status }: { status: CatalogStatus }) =>
  ["received", "preparing", "needs_info"].includes(status);

export const CURRENCIES: { value: CatalogCurrency; label: string }[] = [
  { value: "usd", label: "USD" },
  { value: "cup", label: "CUP" },
];

const MB = 1024 * 1024;
export const CATALOG_ACCEPT =
  ".xlsx,.xls,.csv,.tsv,.txt,.pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.zip";

export const fileSize = (bytes: number) =>
  bytes >= MB
    ? `${(bytes / MB).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Why these files cannot be added to the ones already there; the server checks it again. */
export function filesProblem(
  current: { size: number }[],
  added: { name: string; size: number }[],
): string | null {
  const heavy = added.find(({ size }) => size > 10 * MB);
  if (heavy) return `«${heavy.name}» ocupa más de 10 MB.`;
  const all = [...current, ...added];
  if (all.length > 10) return "Puedes enviar hasta 10 archivos.";
  if (all.reduce((sum, { size }) => sum + size, 0) > 40 * MB)
    return "Entre todos los archivos puedes enviar hasta 40 MB.";
  return null;
}

/** One link per line; spaces also separate them, since a link has none. */
export const linksFrom = (text: string) => text.split(/\s+/).filter(Boolean);

/** Whether «Preparar la tienda» can read it. */
export const isSpreadsheet = ({ name }: { name: string }) => /\.(xlsx|csv|tsv|txt)$/i.test(name);

export const catalogError = (cause: unknown, fallback: string) =>
  apiMessage(cause) ?? explainError(cause, fallback);
