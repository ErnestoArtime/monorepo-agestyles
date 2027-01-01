export type StatusLabelMap = Record<string, string>;

export const ORDER_STATUS_LABELS: StatusLabelMap = {
  pending: "Pendiente",
  completed: "Completada",
  canceled: "Cancelada",
  requires_action: "Requiere acción",
  archived: "Archivada",
  not_fulfilled: "Sin preparar",
  preparing: "En preparación",
  partially_prepared: "Preparada parcialmente",
  ready: "Lista para envío",
  partially_fulfilled: "Preparada parcialmente",
  fulfilled: "Preparada",
  partially_shipped: "Enviada parcialmente",
  shipped: "Enviada",
  partially_delivered: "Entregada parcialmente",
  delivered: "Entregada",
  not_paid: "Sin pagar",
  awaiting: "Pendiente de pago",
  authorized: "Autorizado",
  partially_authorized: "Autorizado parcialmente",
  captured: "Pagado",
  partially_captured: "Pagado parcialmente",
  refunded: "Reembolsado",
  partially_refunded: "Reembolsado parcialmente",
};

export const PAYMENT_STATUS_LABELS: StatusLabelMap = {
  awaiting: "Pendiente de pago",
  not_paid: "Sin pagar",
  partially_authorized: "Autorizado parcialmente",
  requires_action: "Requiere acción",
  canceled: "Cancelado",
  failed: "Pago fallido",
  pending: "Pendiente",
  authorized: "Autorizado",
  captured: "Pagado",
  partially_captured: "Pagado parcialmente",
  refunded: "Reembolsado",
  partially_refunded: "Reembolsado parcialmente",
};

const LINE_LABELS: StatusLabelMap = {
  not_fulfilled: "Sin preparar",
  preparing: "En preparación",
  partially_prepared: "En preparación",
  ready: "Listo para enviar",
  partially_shipped: "Enviado en parte",
  shipped: "Enviado",
  delivered: "Entregado",
  canceled: "Cancelado",
};
const PICKUP_LABELS: StatusLabelMap = {
  ...LINE_LABELS,
  ready: "Listo para recoger",
  partially_shipped: "Recogido en parte",
  shipped: "Listo para recoger",
  delivered: "Recogido",
};

/** How a product of an order is. The units are only told when it goes in parts (AG-304). */
export function lineStatusText(
  line: { status: string; quantity: number; ready_quantity: number; shipped_quantity: number },
  pickup: boolean,
): string {
  const label = (pickup ? PICKUP_LABELS : LINE_LABELS)[line.status] ?? "En proceso";
  const units = (done: number, what: string) =>
    done > 0 && done < line.quantity ? ` · ${done} de ${line.quantity} ${what}` : "";
  return line.status === "partially_shipped"
    ? label + units(line.shipped_quantity, "unidades")
    : line.status === "partially_prepared"
      ? label + units(line.ready_quantity, "listas")
      : label;
}

export function getStatusLabel(
  statusKey: string,
  map: StatusLabelMap = ORDER_STATUS_LABELS,
): string {
  return map[statusKey] ?? statusKey.replaceAll("_", " ");
}
