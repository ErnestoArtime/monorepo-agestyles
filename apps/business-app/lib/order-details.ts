import type { BadgeTone } from "@agestyles/ui-native";

type OrderItem = {
  id: string;
  title?: string;
  variant_title?: string | null;
  variant_sku?: string | null;
  thumbnail?: string | null;
  quantity: number;
  unit_price?: number;
  total?: number;
  requires_shipping?: boolean;
};

type Fulfillment = {
  id: string;
  created_at?: string | null;
  packed_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  canceled_at?: string | null;
  items?: { line_item_id?: string | null; quantity: number }[];
};

type Address = {
  first_name?: string;
  last_name?: string;
  phone?: string;
  address_1?: string;
  address_2?: string;
  city?: string;
  province?: string;
  postal_code?: string;
  /** `location`: the point the buyer marked on the map. */
  metadata?: { location?: { lat?: number; lng?: number } | null } | null;
};

export type PaymentProof = "pending" | "verified" | "rejected";

/** What the buyer declared, to look for it in the store's account (AG-251). */
export type OrderProof = {
  id: string;
  amount: number;
  currency_code: string;
  method: string;
  reference: string;
  notes?: string | null;
  receipt_url?: string | null;
  has_receipt_image?: boolean;
  sent_at?: string;
};
type Decision = { by: string; reason?: string | null; at: string };

export type BusinessOrder = {
  id: string;
  display_id?: number | string;
  status?: string;
  payment_status?: string;
  /** Last proof the buyer sent for a manual payment, reviewed by the administration. */
  proof?: PaymentProof;
  proofUnavailable?: boolean;
  /** The store recorded the payment itself (AG-208): who, how and when. */
  collected?: { by: string; method: string; at: string };
  payment?: OrderProof;
  rejected?: Decision;
  /** The sales agent it came through, only for who may see the commissions (AG-304). */
  agent?: { name: string; commission: number; status: "pending" | "paid" | "reversed" };
  /** A payment that was recorded and then undone. */
  voided?: Decision;
  /** Only in the store's list, which has no address. */
  buyer_name?: string | null;
  metadata?: Record<string, unknown> | null;
  fulfillment_status?: string;
  created_at?: string;
  currency_code?: string;
  email?: string | null;
  seller?: { name?: string } | null;
  total?: number;
  subtotal?: number;
  shipping_total?: number;
  tax_total?: number;
  discount_total?: number;
  items?: OrderItem[];
  fulfillments?: Fulfillment[];
  shipping_address?: Address | null;
  shipping_methods?: { id: string; name?: string }[];
};

export const ORDER_PROGRESS_FIELDS = [
  "id",
  "display_id",
  "status",
  "payment_status",
  "fulfillment_status",
  "created_at",
  "currency_code",
  "total",
  "email",
  "items.id",
  "items.quantity",
  "items.requires_shipping",
  "fulfillments.id",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.items.line_item_id",
  "fulfillments.items.quantity",
  "shipping_methods.id",
  "shipping_methods.name",
].join(",");

export const ORDER_DETAIL_FIELDS = [
  ORDER_PROGRESS_FIELDS,
  "subtotal",
  "shipping_total",
  "tax_total",
  "discount_total",
  "metadata",
  "items.title",
  "items.variant_sku",
  "items.thumbnail",
  "items.variant_title",
  "items.unit_price",
  "items.total",
  "fulfillments.created_at",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.phone",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
  "shipping_address.metadata",
].join(",");

/** The buyer comes for it: nothing is sent, so «envío» and «despachado» would confuse (AG-203). */
export const isPickup = (order?: BusinessOrder | null) =>
  Boolean(order?.shipping_methods?.some(({ name }) => /recogida/i.test(name ?? "")));

export type DeliveryStage =
  "pending" | "preparing" | "ready" | "dispatched" | "partial" | "delivered" | "other";

type DeliveryStatus = { stage: DeliveryStage; label: string; tone: BadgeTone };

function coveredQuantities(order: BusinessOrder, deliveredOnly: boolean) {
  const quantities = new Map<string, number>();
  for (const fulfillment of order.fulfillments ?? []) {
    if (fulfillment.canceled_at || (deliveredOnly && !fulfillment.delivered_at)) continue;
    for (const item of fulfillment.items ?? []) {
      const quantity = Number(item.quantity);
      if (item.line_item_id && Number.isFinite(quantity) && quantity > 0) {
        quantities.set(item.line_item_id, (quantities.get(item.line_item_id) ?? 0) + quantity);
      }
    }
  }
  return quantities;
}

export function deliveryLines(order: BusinessOrder, deliveredOnly = true) {
  const covered = coveredQuantities(order, deliveredOnly);
  return (order.items ?? [])
    .filter((item) => item.requires_shipping !== false && Number(item.quantity) > 0)
    .map((item) => ({
      ...item,
      covered: Math.min(Number(item.quantity), covered.get(item.id) ?? 0),
      remaining: Math.max(0, Number(item.quantity) - (covered.get(item.id) ?? 0)),
    }));
}

export function orderDeliveryStatus(order: BusinessOrder): DeliveryStatus {
  const active = (order.fulfillments ?? []).filter((fulfillment) => !fulfillment.canceled_at);
  // Going back a stage cancels the parcel, not the order: it is to be prepared again (AG-301).
  if (
    order.status === "canceled" ||
    (order.fulfillment_status === "canceled" && !order.fulfillments?.length)
  )
    return { stage: "other", label: "Cancelada", tone: "error" };
  const lines = deliveryLines(order);
  if (lines.length && lines.every((line) => line.remaining === 0))
    return { stage: "delivered", label: "Entregada", tone: "success" };
  if (active.some((fulfillment) => fulfillment.delivered_at)) {
    if (!lines.length && !order.items?.length && order.fulfillment_status === "delivered")
      return { stage: "delivered", label: "Entregada", tone: "success" };
    if (lines.length && !lines.some((line) => line.covered > 0))
      return { stage: "other", label: "Entrega sin conciliar", tone: "warning" };
    return { stage: "partial", label: "Entrega parcial", tone: "warning" };
  }
  if (order.fulfillment_status === "partially_delivered")
    return { stage: "partial", label: "Entrega parcial", tone: "warning" };
  if (order.items?.length && !lines.length)
    return { stage: "other", label: "Sin envío", tone: "neutral" };
  if (
    active.some((fulfillment) => fulfillment.shipped_at) ||
    ["shipped", "partially_shipped"].includes(order.fulfillment_status ?? "")
  )
    return {
      stage: "dispatched",
      label: isPickup(order) ? "Lista para recoger" : "Despachada",
      tone: "neutral",
    };
  if (active.some((fulfillment) => fulfillment.packed_at))
    return {
      stage: "ready",
      label: isPickup(order) ? "Preparada" : "Lista para envío",
      tone: "neutral",
    };
  if (
    active.length ||
    ["fulfilled", "partially_fulfilled"].includes(order.fulfillment_status ?? "")
  )
    return { stage: "preparing", label: "En preparación", tone: "warning" };
  if (!lines.length && !order.items?.length && order.fulfillment_status === "delivered")
    return { stage: "delivered", label: "Entregada", tone: "success" };
  return { stage: "pending", label: "Sin preparar", tone: "neutral" };
}

const ORDER_PAYMENT_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  not_paid: { label: "Sin pagar", tone: "warning" },
  awaiting: { label: "En espera", tone: "warning" },
  // Orders are paid straight to the store: «authorized» only means the order was accepted.
  authorized: { label: "Por cobrar", tone: "warning" },
  partially_authorized: { label: "Autorización parcial", tone: "warning" },
  captured: { label: "Cobrado", tone: "success" },
  partially_captured: { label: "Cobro parcial", tone: "warning" },
  partially_refunded: { label: "Reembolso parcial", tone: "warning" },
  refunded: { label: "Reembolsado", tone: "neutral" },
  canceled: { label: "Cancelado", tone: "error" },
  requires_action: { label: "Requiere acción", tone: "warning" },
};

const PROOF_LABELS: Record<PaymentProof, { label: string; tone: BadgeTone }> = {
  pending: { label: "Comprobante en revisión", tone: "warning" },
  verified: { label: "Cobrado", tone: "success" },
  rejected: { label: "Comprobante rechazado", tone: "error" },
};

const COLLECTION: Record<string, string> = {
  cash: "en efectivo",
  transfer: "por transferencia",
};
/** «Cobrado en efectivo · lo registró Ana · 28 dic 2026». */
export const collectionLabel = (
  { by, method, at }: NonNullable<BusinessOrder["collected"]>,
  date: (value: string) => string,
) => [`Cobrado ${COLLECTION[method] ?? ""}`.trim(), `lo registró ${by}`, date(at)].join(" · ");

/** Nothing says this order was paid yet. A proof under review can still be confirmed. */
export const needsCollection = (order: BusinessOrder) =>
  order.status !== "canceled" &&
  !order.proofUnavailable &&
  order.proof !== "verified" &&
  Number(order.total) > 0 &&
  ["not_paid", "awaiting", "authorized"].includes(order.payment_status ?? "");

export function canCancelOrder(order: BusinessOrder) {
  return (
    order.status === "pending" &&
    !order.metadata?.pos_payment_method &&
    ["not_paid", "awaiting", "authorized"].includes(order.payment_status ?? "") &&
    !order.proofUnavailable &&
    (!order.proof || order.proof === "rejected") &&
    ["not_fulfilled", "canceled", "partially_fulfilled", "fulfilled"].includes(
      order.fulfillment_status ?? "",
    ) &&
    !order.fulfillments?.some(
      (fulfillment) =>
        !fulfillment.canceled_at && (fulfillment.shipped_at || fulfillment.delivered_at),
    )
  );
}

/**
 * What has to be undone before canceling, as `order-cancel` checks it in the server: a proof
 * waiting, the payment recorded, and an order that already left or waits to be picked up.
 */
export function cancelObstacle(order: BusinessOrder): "proof" | "paid" | "sent" | null {
  const sent = order.fulfillments?.some((entry) => !entry.canceled_at && entry.shipped_at);
  if (
    order.status !== "pending" ||
    order.metadata?.pos_payment_method ||
    order.fulfillments?.some((entry) => !entry.canceled_at && entry.delivered_at)
  )
    return null;
  if (order.proof === "pending") return "proof";
  if (order.proof === "verified") return "paid";
  return sent ? "sent" : null;
}

export function orderPaymentStatus(status?: string, proof?: PaymentProof, orderStatus?: string) {
  // Mercur may still show the cart's authorization for another store.
  if (
    orderStatus === "canceled" &&
    (!proof || proof === "rejected") &&
    ["not_paid", "awaiting", "authorized"].includes(status ?? "")
  )
    return ORDER_PAYMENT_LABELS.canceled;
  // Medusa's own final states win; before them, the proof says more than «authorized».
  if (proof && (!status || ["not_paid", "awaiting", "authorized"].includes(status)))
    return PROOF_LABELS[proof];
  return (
    ORDER_PAYMENT_LABELS[status ?? ""] ?? { label: "Sin información", tone: "neutral" as const }
  );
}

export function orderTitle(order: Pick<BusinessOrder, "display_id" | "id">) {
  return `Pedido #${order.display_id ?? order.id.slice(-6)}`;
}

export const buyerName = (order: BusinessOrder) =>
  order.buyer_name ||
  [order.shipping_address?.first_name, order.shipping_address?.last_name]
    .filter(Boolean)
    .join(" ") ||
  null;

const itemName = (item: OrderItem) =>
  [item.title ?? "Artículo", /^default/i.test(item.variant_title ?? "") ? "" : item.variant_title]
    .filter(Boolean)
    .join(" ");

/** «2 × Guayabera L · 1 × Gorra y 3 más». */
export function itemsLine(order: BusinessOrder, shown = 2) {
  const items = (order.items ?? []).filter((item) => item.title);
  const names = items.slice(0, shown).map((item) => `${item.quantity} × ${itemName(item)}`);
  return names.length
    ? names.join(" · ") + (items.length > shown ? ` y ${items.length - shown} más` : "")
    : null;
}

/** The pesos the buyer agreed to pay, fixed when they chose CUP (AG-78). */
export function agreedCup(order: BusinessOrder) {
  const raw = order.metadata?.agestyles_settlement as
    { currency?: string; amount?: number; rate?: number; valid_until?: string } | undefined;
  const amount = Number(raw?.amount);
  if (raw?.currency !== "cup" || !(amount > 0)) return null;
  return { amount, rate: Number(raw.rate), until: raw.valid_until ?? null };
}

/** What has to be received: the pesos agreed, or the total of the order. */
export function amountDue(order: BusinessOrder) {
  const cup = agreedCup(order);
  return cup
    ? { amount: cup.amount, currency: "cup" }
    : { amount: Number(order.total ?? 0), currency: order.currency_code ?? "usd" };
}

/** What the buyer wrote for the delivery. */
export function deliveryNote(order: BusinessOrder) {
  const note = order.metadata?.delivery_note;
  return typeof note === "string" && note.trim() ? note.trim().slice(0, 300) : null;
}

const CANCELED_BY: Record<string, string> = {
  customer: "Lo canceló el comprador",
  store: "Lo canceló la tienda",
  marketplace: "Lo canceló la administración de AgeStyles",
};
export function cancellation(order: BusinessOrder) {
  const said = order.metadata?.agestyles_cancellation as
    { reason?: string; by?: string } | undefined;
  return order.status === "canceled" && said?.reason
    ? { title: CANCELED_BY[said.by ?? ""] ?? "Motivo de la cancelación", reason: said.reason }
    : null;
}

export function orderAddress(order: BusinessOrder) {
  const address = order.shipping_address;
  return [
    address?.address_1,
    address?.address_2,
    address?.city,
    address?.province,
    address?.postal_code,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The point marked on the map, or the written address when there is none. */
export function orderMapUrl(order: BusinessOrder) {
  if (isPickup(order)) return null;
  const point = order.shipping_address?.metadata?.location;
  const lat = Number(point?.lat);
  const lng = Number(point?.lng);
  const marked =
    point?.lat != null && point.lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const where = marked ? `${lat},${lng}` : orderAddress(order);
  return where
    ? {
        url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`,
        marked,
      }
    : null;
}

type Money = (amount: number, currency?: string) => string;

/** What to send to the buyer or keep: plain text for WhatsApp. */
export function orderSummaryText(order: BusinessOrder, store: string | undefined, money: Money) {
  const cup = agreedCup(order);
  const payment = orderPaymentStatus(order.payment_status, order.proof, order.status);
  return [
    `${orderTitle(order)}${store ? ` · ${store}` : ""}`,
    "",
    ...(order.items ?? []).map(
      (item) =>
        `${item.quantity} × ${itemName(item)}${item.total == null ? "" : ` · ${money(item.total, order.currency_code)}`}`,
    ),
    "",
    Number(order.shipping_total) > 0
      ? `Envío: ${money(Number(order.shipping_total), order.currency_code)}`
      : null,
    `Total: ${money(Number(order.total ?? 0), order.currency_code)}`,
    cup ? `A pagar en CUP: ${money(cup.amount, "cup")}` : null,
    `Pago: ${payment.label}`,
    `Entrega: ${orderDeliveryStatus(order).label}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** What whoever takes the order needs, and nothing about how it was paid but what to collect. */
export function courierText(order: BusinessOrder, money: Money) {
  const map = orderMapUrl(order);
  const due = amountDue(order);
  const note = deliveryNote(order);
  return [
    orderTitle(order),
    itemsLine(order, 20),
    "",
    buyerName(order),
    order.shipping_address?.phone ? `Teléfono: ${order.shipping_address.phone}` : null,
    orderAddress(order) || null,
    note ? `Nota: ${note}` : null,
    map?.marked ? `Mapa: ${map.url}` : null,
    "",
    needsCollection(order)
      ? `Cobrar: ${money(due.amount, due.currency)}`
      : "No hay nada que cobrar",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** The parcel whose stage can be undone and which one it is (AG-251). */
export function currentStage(order?: BusinessOrder | null) {
  const parcel = [...(order?.fulfillments ?? [])].reverse().find((entry) => !entry.canceled_at);
  if (!parcel || order?.status === "canceled") return null;
  const from: "delivered" | "dispatched" | "ready" | "preparing" = parcel.delivered_at
    ? "delivered"
    : parcel.shipped_at
      ? "dispatched"
      : parcel.packed_at
        ? "ready"
        : "preparing";
  return { id: parcel.id, from };
}

/** Units can leave an order nobody has paid nor started to prepare. */
export const canReduce = (order: BusinessOrder) =>
  order.status === "pending" &&
  needsCollection(order) &&
  order.proof !== "pending" &&
  !(Number(order.discount_total) > 0) &&
  !order.fulfillments?.some((entry) => !entry.canceled_at);
