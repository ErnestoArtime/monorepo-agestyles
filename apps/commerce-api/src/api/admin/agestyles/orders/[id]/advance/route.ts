import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { POST as sellerFulfillment } from "../../../../../vendor/agestyles/orders/[id]/fulfillments/route";

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};
type Fulfillment = {
  id: string;
  packed_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  canceled_at?: string | null;
  items?: { line_item_id?: string | null; quantity: number }[];
};

/**
 * Administración puede llevar un pedido a la siguiente etapa de entrega (preparar → listo →
 * despachado → entregado) en nombre de la tienda: sirve para simular una entrega en pruebas o
 * corregir un pedido atascado. Reutiliza la ruta de la tienda con el contexto de la tienda
 * dueña del pedido, así se aplican exactamente las mismas validaciones, inventario y avisos.
 * Las rutas `/admin` exigen una sesión de administración.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id;
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const [{ data: links }, { data: orders }] = await Promise.all([
    query.graph({ entity: "order_seller", fields: ["seller_id"], filters: { order_id: orderId } }),
    query.graph({
      entity: "order",
      fields: [
        "id",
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
      ],
      filters: { id: orderId, is_draft_order: false },
    }),
  ]);
  const sellerId = (links[0] as { seller_id?: string } | undefined)?.seller_id;
  const order = orders[0] as
    | {
        items?: { id: string; quantity: number; requires_shipping?: boolean }[];
        fulfillments?: Fulfillment[];
      }
    | undefined;
  if (!sellerId || !order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  }

  const active = (order.fulfillments ?? []).find((f) => !f.canceled_at && !f.delivered_at);
  // The stage the person was looking at: a second press finds the order already in the next one.
  const from = (req.body as { from?: unknown } | undefined)?.from;
  const stage = !active
    ? "pending"
    : !active.packed_at
      ? "preparing"
      : !active.shipped_at
        ? "ready"
        : "dispatched";
  if (typeof from === "string" && from !== stage) {
    res.json({ ok: true, changed: false, stage });
    return;
  }
  let body: Record<string, unknown>;
  if (active) {
    // `start` already created the fulfillment, so the next step is ready → dispatch → deliver.
    body = {
      action: !active.packed_at ? "ready" : !active.shipped_at ? "dispatch" : "deliver",
      fulfillment_id: active.id,
    };
  } else {
    const done = new Map<string, number>();
    for (const f of order.fulfillments ?? []) {
      if (f.canceled_at) continue;
      for (const item of f.items ?? []) {
        if (item.line_item_id)
          done.set(item.line_item_id, (done.get(item.line_item_id) ?? 0) + Number(item.quantity));
      }
    }
    const items = (order.items ?? [])
      .filter((item) => item.requires_shipping !== false)
      .map((item) => ({ id: item.id, quantity: item.quantity - (done.get(item.id) ?? 0) }))
      .filter((item) => item.quantity > 0);
    if (!items.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "El pedido ya está totalmente entregado.",
      );
    }
    const { data: locations } = await query.graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id: sellerId },
    });
    const location = (locations[0] as { stock_location_id?: string } | undefined)
      ?.stock_location_id;
    if (!location) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "La tienda no tiene almacén asignado.");
    }
    body = { action: "start", location_id: location, items };
  }

  const delegated = Object.assign(Object.create(req), {
    body,
    params: { ...req.params, id: orderId },
    seller_context: { seller_id: sellerId },
    permissions: { orders: "manage" },
    permissions_enforced: true,
  });
  await sellerFulfillment(delegated, res);
}
