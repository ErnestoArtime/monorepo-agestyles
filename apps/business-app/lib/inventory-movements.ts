import { explainError } from "@agestyles/api-client/error-cause";
import { Platform, Share } from "react-native";

export type MovementType = "alta" | "baja" | "venta" | "ajuste";

export type InventoryMovement = {
  id: string;
  inventory_item_id: string;
  location_id: string;
  type: MovementType;
  delta: number;
  quantity_before: number;
  quantity_after: number;
  reason: string | null;
  actor_id: string;
  actor_email: string | null;
  title: string | null;
  sku: string | null;
  location_name: string | null;
  created_at: string;
};

export const MOVEMENT_PATH = "/vendor/agestyles/inventory-movements";

export const MOVEMENT_TYPE_OPTIONS: { value: MovementType; label: string; help: string }[] = [
  { value: "alta", label: "Alta", help: "Entrada de mercancía: suma unidades." },
  { value: "baja", label: "Baja", help: "Salida por rotura, pérdida o uso: resta unidades." },
  {
    value: "venta",
    label: "Venta",
    help: "Venta hecha fuera de la tienda online: resta unidades.",
  },
  { value: "ajuste", label: "Ajuste", help: "Escribe el stock contado; el motivo es obligatorio." },
];

export const MOVEMENT_TYPE_LABEL: Record<MovementType, string> = {
  alta: "Alta",
  baja: "Baja",
  venta: "Venta",
  ajuste: "Ajuste",
};

export type Period = "7" | "30" | "all";
export const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "all", label: "Todo" },
];

export function movementQuery({
  type,
  period,
  asOf,
  inventoryItemId,
  actorId,
  limit,
  offset,
  withOrders,
}: {
  type?: MovementType;
  period: Period;
  asOf: number;
  inventoryItemId?: string;
  actorId?: string;
  limit?: number;
  offset?: number;
  withOrders?: boolean;
}) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (inventoryItemId) params.set("inventory_item_id", inventoryItemId);
  if (actorId) params.set("actor_id", actorId);
  params.set("to", new Date(asOf).toISOString());
  if (period !== "all") {
    params.set("from", new Date(asOf - Number(period) * 24 * 60 * 60 * 1000).toISOString());
  }
  if (limit) params.set("limit", String(limit));
  if (offset) params.set("offset", String(offset));
  if (withOrders) params.set("with_orders", "1");
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Who appears in the history, by id. Somebody without an email is told apart with a number: three
 * «Usuario» in the filter could not be chosen between.
 */
export function nameActors(known: Map<string, string>, movements: InventoryMovement[]) {
  const next = new Map(known);
  for (const { actor_id, actor_email } of movements) {
    if (!actor_id || next.has(actor_id)) continue;
    const unnamed = [...next.values()].filter((name) => /^Usuario \d+$/.test(name)).length;
    next.set(actor_id, actor_email ?? `Usuario ${unnamed + 1}`);
  }
  return next.size === known.size ? known : next;
}

export function formatMovementDate(value: string) {
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

/** Keep one UTF-8 BOM even when Response.text() removed it during decoding. */
export async function deliverCsv(csv: string, filename: string) {
  if (!csv.startsWith("\uFEFF")) csv = "\uFEFF" + csv;
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return;
  }
  const sharing = await import("expo-sharing").catch(() => null);
  if (!sharing || !(await sharing.isAvailableAsync())) {
    await Share.share({ title: filename, message: csv });
    return;
  }
  const fs = await import("expo-file-system/legacy");
  if (!fs.cacheDirectory) throw new Error("No se pudo preparar el archivo.");
  const path = fs.cacheDirectory + Date.now() + "-" + filename;
  try {
    await fs.writeAsStringAsync(path, csv);
    await sharing.shareAsync(path, {
      mimeType: "text/csv",
      UTI: "public.comma-separated-values-text",
      dialogTitle: filename,
    });
  } finally {
    // Android may open the attachment after its chooser has closed.
    setTimeout(
      () => void fs.deleteAsync(path, { idempotent: true }).catch(() => undefined),
      300000,
    );
  }
}

/** API messages are Spanish for validation errors; anything else gets a generic message. */
export function movementErrorMessage(cause: unknown, fallback: string) {
  const status = (cause as { status?: number })?.status;
  const message = (cause as { message?: string })?.message;
  if (status === 400 && message && /[áéíóúñ]|stock|motivo|cantidad|ajust/i.test(message)) {
    return message;
  }
  if (status === 403) return "Tu rol no permite registrar movimientos de inventario.";
  if (status === 404) return "No se encontró ese artículo o ubicación en tu tienda.";
  return explainError(cause, fallback);
}
