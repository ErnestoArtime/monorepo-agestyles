import type {
  AuthenticatedMedusaRequest as Request,
  MedusaResponse,
} from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk";
import {
  beginReturnOrderWorkflow,
  requestItemReturnWorkflow,
  confirmReturnRequestWorkflow,
  beginReceiveReturnWorkflow,
  receiveItemReturnRequestWorkflow,
} from "@medusajs/medusa/core-flows";
import { confirmReturnReceiveWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import {
  agentReturnSettlement,
  withReturnAgentLock,
} from "../../../../../../lib/agent-online-sales";
import { settleAgentSaleWorkflow } from "../../../../../../workflows/settle-agent-sale";

const schema = z
  .object({
    item_id: z.string().min(1),
    quantity: z.number().int().positive(),
    remaining: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();
type Input = z.infer<typeof schema> & {
  order_id: string;
  location_id: string;
  created_by: string;
  sale_id: string | null;
};

const prepareSettlement = createStep(
  "agestyles-prepare-return-settlement",
  async (input: Parameters<typeof agentReturnSettlement>[1], { container }) =>
    new StepResponse(await agentReturnSettlement(container, input)),
);

// Keep Medusa's compensation chain and inventory adjustments together.
const receive = createWorkflow("agestyles-admin-receive", function (input: Input) {
  const start = beginReturnOrderWorkflow.runAsStep({
    input: {
      order_id: input.order_id,
      location_id: input.location_id,
      created_by: input.created_by,
      metadata: { admin_reason: input.reason },
    },
  });
  const ref = transform(start, (s) => s.return_id!);
  const items = transform(input, (i) => [{ id: i.item_id, quantity: i.quantity }]);
  requestItemReturnWorkflow.runAsStep({ input: { return_id: ref, items } });
  confirmReturnRequestWorkflow.runAsStep({
    input: { return_id: ref, confirmed_by: input.created_by },
  });
  beginReceiveReturnWorkflow.runAsStep({ input: { return_id: ref, created_by: input.created_by } });
  receiveItemReturnRequestWorkflow.runAsStep({ input: { return_id: ref, items } });
  // Mercur's version restocks the inventory of the store's offer; Medusa's only knows the variant's
  // and would leave most offers without their unit back, without any error.
  confirmReturnReceiveWorkflow.runAsStep({
    input: { return_id: ref, confirmed_by: input.created_by },
  });
  const settlement = prepareSettlement({
    sale_id: input.sale_id,
    item_id: input.item_id,
    quantity: input.quantity,
    return_id: ref,
  });
  when("settle-received-agent-sale", { settlement }, ({ settlement }) => !!settlement).then(() =>
    settleAgentSaleWorkflow.runAsStep({ input: settlement! }),
  );
  return new WorkflowResponse({ id: ref });
});
function authorize(req: Request) {
  if (req.auth_context?.actor_type !== "user" || !req.auth_context.actor_id)
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Solo Administración.");
}
type OfferStock = {
  id: string;
  seller_id: string;
  inventory_item_link?: {
    required_quantity?: number;
    inventory_item?: { id: string; location_levels?: { location_id: string }[] };
  }[];
};

// Mercur 2.4.1 skips missing offer links and accepts a location matching only
// part of a bundle. Require a stock level for each component at the shipping site.
function canRestock(offer: OfferStock | undefined, sellerId: string, locationId: string) {
  const links = offer?.inventory_item_link;
  return (
    !!offer?.id &&
    offer.seller_id === sellerId &&
    Array.isArray(links) &&
    links.length > 0 &&
    links.every(
      (link) =>
        Number(link.required_quantity ?? 1) > 0 &&
        link.inventory_item?.id &&
        link.inventory_item.location_levels?.some((level) => level.location_id === locationId),
    )
  );
}

async function load(req: Request) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const order_id = req.params.id;
  const { data: links } = await query.graph({
    entity: "order_seller",
    fields: ["seller_id"],
    filters: { order_id },
  });
  const {
    data: [order],
  } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "status",
      "items.id",
      "items.title",
      "items.variant_title",
      "items.quantity",
      "items.detail.delivered_quantity",
      "items.offer.id",
      "items.offer.seller_id",
      "items.offer.inventory_item_link.required_quantity",
      "items.offer.inventory_item_link.inventory_item.id",
      "items.offer.inventory_item_link.inventory_item.location_levels.location_id",
      "fulfillments.location_id",
      "fulfillments.canceled_at",
      "fulfillments.delivered_at",
      "fulfillments.items.line_item_id",
    ],
    filters: { id: order_id, is_draft_order: false },
  });
  if (!order || links.length !== 1)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  const { data: locations } = await query.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: links[0].seller_id },
  });
  const { data: returns } = await query.graph({
    entity: "return",
    fields: ["id", "status", "metadata", "items.item_id", "items.quantity"],
    filters: { order_id },
  });
  const lines = (order.items ?? []).flatMap((item) => {
    if (!item || order.status === "canceled") return [];
    const shipped = (order.fulfillments ?? []).filter(
      (f) => f?.delivered_at && !f.canceled_at && f.items?.some((i) => i?.line_item_id === item.id),
    );
    const location_id = shipped[0]?.location_id;
    if (
      !location_id ||
      shipped.some((f) => f?.location_id !== location_id) ||
      !locations.some((l) => l.stock_location_id === location_id) ||
      !canRestock((item as { offer?: OfferStock }).offer, links[0].seller_id, location_id)
    )
      return [];
    const used = returns
      .filter((r) => r.status !== "canceled")
      .flatMap((r) => r.items ?? [])
      .reduce((n, i) => n + (i?.item_id === item.id ? Number(i.quantity) : 0), 0);
    const remaining =
      Math.min(Number(item.quantity), Number(item.detail?.delivered_quantity ?? 0)) - used;
    return remaining > 0
      ? [
          {
            id: item.id,
            // «Default» is the name of the only variant, which says nothing to anybody.
            title: [
              item.title,
              /^default/i.test(item.variant_title ?? "") ? "" : item.variant_title,
            ]
              .filter(Boolean)
              .join(" · "),
            location_id,
            remaining,
          },
        ]
      : [];
  });
  return {
    seller_id: links[0].seller_id,
    lines,
    history: returns.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.metadata?.admin_reason,
      quantity: r.items?.reduce((n, i) => n + Number(i?.quantity), 0),
    })),
  };
}
export async function GET(req: Request, res: MedusaResponse) {
  authorize(req);
  const { lines, history } = await load(req);
  res.json({ lines, history });
}
export async function POST(req: Request, res: MedusaResponse) {
  authorize(req);
  const parsed = schema.safeParse(req.body);
  if (!parsed.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa cantidad y motivo.");
  const body = parsed.data;
  const order_id = req.params.id;
  const result = await req.scope.resolve(Modules.LOCKING).execute(
    ["admin-return:" + order_id, "agestyles-agent-order:" + order_id],
    async () => {
      const { lines, seller_id } = await load(req);
      const line = lines.find((l) => l.id === body.item_id);
      if (!line || body.remaining !== line.remaining || body.quantity > line.remaining)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Cantidad no disponible. Actualiza el pedido.",
        );
      return withReturnAgentLock(
        req.scope,
        order_id,
        seller_id,
        async (sale_id) =>
          (
            await receive(req.scope).run({
              input: {
                ...body,
                sale_id,
                location_id: line.location_id,
                created_by: req.auth_context.actor_id,
                order_id,
              },
            })
          ).result,
      );
    },
    { timeout: 20 },
  );
  res.json(result);
}
