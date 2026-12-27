import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { MedusaContainer } from "@medusajs/framework/types";
import type { OrderTracking } from "@agestyles/domain/tracking" with {
  "resolution-mode": "import",
};

type OrderDetail = {
  id: string;
  status?: string;
  shipping_methods?: { name?: string | null }[] | null;
  items?: { id: string; title: string; quantity: number }[];
  fulfillments?: {
    id: string;
    packed_at?: string | Date | null;
    shipped_at?: string | Date | null;
    delivered_at?: string | Date | null;
    canceled_at?: string | Date | null;
    items?: { line_item_id: string | null; quantity: number }[];
    labels?: { tracking_number: string; tracking_url?: string | null }[];
  }[];
};

type QueryGraph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: OrderDetail[] }>;
};

const fields = [
  "id",
  "status",
  "items.id",
  "items.title",
  "items.quantity",
  "fulfillments.id",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.items.line_item_id",
  "fulfillments.items.quantity",
  "fulfillments.labels.tracking_number",
  "fulfillments.labels.tracking_url",
  "shipping_methods.name",
];

/**
 * `@agestyles/domain` is ESM and this app compiles to CommonJS, so the pure
 * rule is loaded through a cached dynamic import typed structurally.
 */
type TrackingRules = {
  buildOrderTracking(order: {
    id: string;
    status?: string;
    items: { id: string; title: string; quantity: number }[];
    fulfillments: {
      id: string;
      packed_at?: string | Date | null;
      shipped_at?: string | Date | null;
      delivered_at?: string | Date | null;
      canceled_at?: string | Date | null;
      items: { line_item_id: string | null; quantity: number }[];
      labels?: { tracking_number: string; tracking_url?: string | null }[];
    }[];
  }): OrderTracking;
};

let trackingRules: Promise<TrackingRules> | undefined;

function loadTrackingRules(): Promise<TrackingRules> {
  trackingRules ??= import("@agestyles/domain/tracking") as unknown as Promise<TrackingRules>;
  return trackingRules;
}

/**
 * Tracking of the given orders of one customer. Ownership is part of the filter, not an
 * after-the-fact comparison: a foreign order is never loaded, so its lines and labels cannot leak.
 */
export async function customerTracking(
  scope: Pick<MedusaContainer, "resolve">,
  customerId: string,
  orderIds: string | string[],
): Promise<{ tracking: OrderTracking; pickup: boolean }[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as QueryGraph;
  const { data } = await query.graph({
    entity: "order",
    fields,
    filters: { id: orderIds, is_draft_order: false, customer_id: customerId },
  });
  const { buildOrderTracking } = await loadTrackingRules();
  return data.map((order) => ({
    pickup: Boolean(order.shipping_methods?.some(({ name }) => /recogida/i.test(name ?? ""))),
    tracking: buildOrderTracking({
      id: order.id,
      status: order.status,
      items: (order.items ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        quantity: Number(item.quantity),
      })),
      fulfillments: (order.fulfillments ?? [])
        .filter((fulfillment): fulfillment is NonNullable<typeof fulfillment> =>
          Boolean(fulfillment),
        )
        .map((fulfillment) => ({
          id: fulfillment.id,
          packed_at: fulfillment.packed_at ?? null,
          shipped_at: fulfillment.shipped_at ?? null,
          delivered_at: fulfillment.delivered_at ?? null,
          canceled_at: fulfillment.canceled_at ?? null,
          items: (fulfillment.items ?? []).map((item) => ({
            line_item_id: item.line_item_id,
            quantity: Number(item.quantity),
          })),
          labels: (fulfillment.labels ?? []).map((label) => ({
            tracking_number: label.tracking_number,
            tracking_url: label.tracking_url ?? null,
          })),
        })),
    }),
  }));
}
