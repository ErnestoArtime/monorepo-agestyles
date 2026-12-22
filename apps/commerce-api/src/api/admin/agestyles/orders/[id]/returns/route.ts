import { randomUUID } from "node:crypto";
import type {
  AuthenticatedMedusaRequest as Request,
  MedusaResponse,
} from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { createWorkflow, WorkflowResponse, transform } from "@medusajs/framework/workflows-sdk";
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
  ADMIN_RETURN_ATTEMPTS,
  type AdminReturnAttemptsService,
} from "../../../../../../modules/admin-return-attempts";

const schema = z
  .object({
    attempt_id: z.uuidv4(),
    item_id: z.string().min(1),
    quantity: z.number().int().positive(),
    remaining: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();
type AttemptInput = z.infer<typeof schema>;
type Input = AttemptInput & { order_id: string; location_id: string; created_by: string };

// Keep Medusa's compensation chain and inventory adjustments together.
const receive = createWorkflow(
  {
    name: "agestyles-admin-receive",
    store: true,
    idempotent: true,
    retentionTime: 86_400,
  },
  function (input: Input) {
    const start = beginReturnOrderWorkflow.runAsStep({
      input: {
        order_id: input.order_id,
        location_id: input.location_id,
        created_by: input.created_by,
        metadata: { admin_reason: input.reason, admin_attempt_id: input.attempt_id },
      },
    });
    const ref = transform(start, (s) => s.return_id!);
    const items = transform(input, (i) => [{ id: i.item_id, quantity: i.quantity }]);
    requestItemReturnWorkflow.runAsStep({ input: { return_id: ref, items } });
    confirmReturnRequestWorkflow.runAsStep({
      input: { return_id: ref, confirmed_by: input.created_by },
    });
    beginReceiveReturnWorkflow.runAsStep({
      input: { return_id: ref, created_by: input.created_by },
    });
    receiveItemReturnRequestWorkflow.runAsStep({ input: { return_id: ref, items } });
    // Preserve AG-156: Mercur restores the seller offer inventory, not variant stock.
    confirmReturnReceiveWorkflow.runAsStep({
      input: { return_id: ref, confirmed_by: input.created_by },
    });
    return new WorkflowResponse({ id: ref });
  },
);
function authorize(req: Request) {
  if (req.auth_context?.actor_type !== "user" || !req.auth_context.actor_id)
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Solo Administración.");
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
    fields: [
      "id",
      "status",
      "metadata",
      "location_id",
      "created_at",
      "items.item_id",
      "items.quantity",
    ],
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
      !locations.some((l) => l.stock_location_id === location_id)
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
            title: [item.title, item.variant_title].filter(Boolean).join(" · "),
            location_id,
            remaining,
          },
        ]
      : [];
  });
  const titles = new Map(
    (order.items ?? []).map((item) => [
      item?.id,
      [item?.title, item?.variant_title].filter(Boolean).join(" · "),
    ]),
  );
  return {
    lines,
    history: returns.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.metadata?.admin_reason,
      attempt_id: r.metadata?.admin_attempt_id,
      location_id: r.location_id,
      created_at: r.created_at,
      items: r.items?.flatMap((item) =>
        item
          ? [
              {
                label: titles.get(item.item_id) ?? item.item_id,
                quantity: Number(item.quantity),
              },
            ]
          : [],
      ),
      quantity: r.items?.reduce((n, i) => n + Number(i?.quantity), 0),
    })),
  };
}
type Attempt = Awaited<ReturnType<AdminReturnAttemptsService["listAdminReturnAttempts"]>>[number];

function attempts(req: Request) {
  return req.scope.resolve<AdminReturnAttemptsService>(ADMIN_RETURN_ATTEMPTS);
}

function sameReceipt(previous: Attempt, body: AttemptInput) {
  return (
    previous.item_id === body.item_id &&
    previous.quantity === body.quantity &&
    previous.expected_remaining === body.remaining &&
    previous.reason === body.reason
  );
}

function conflict(code: string, message: string) {
  return { conflict: { code, message } } as const;
}

export async function GET(req: Request, res: MedusaResponse) {
  authorize(req);
  res.setHeader("Cache-Control", "no-store");
  const ref = req.query?.attempt_id;
  if (ref !== undefined && !z.uuidv4().safeParse(ref).success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa la referencia de recepción.");
  }
  const order_id = req.params.id;
  const summary = await load(req);
  const service = attempts(req);
  const pending = await service.listAdminReturnAttempts({ order_id, receipt_id: null });
  const pending_line_ids = [...new Set(pending.map((row) => row.item_id))];
  const row =
    typeof ref === "string"
      ? (await service.listAdminReturnAttempts({ order_id, attempt_id: ref }, { take: 1 }))[0]
      : undefined;
  const receipt_id = row?.receipt_id;
  const attempt = !ref
    ? undefined
    : receipt_id
      ? { state: "received", id: receipt_id }
      : { state: row ? "pending" : "not_found" };
  const pendingRefs = new Set(pending.map((row) => row.attempt_id));
  const history = summary.history.map((row) => ({
    ...row,
    confirmation_pending: pendingRefs.has(String(row.attempt_id ?? "")),
  }));
  res.json({ ...summary, history, pending_line_ids, attempt, attempt_ref: randomUUID() });
}
export async function POST(req: Request, res: MedusaResponse) {
  authorize(req);
  res.setHeader("Cache-Control", "no-store");
  const requestBody = req.body as { attempt_id?: unknown } | null | undefined;
  if (!requestBody?.attempt_id) {
    res.status(400).json({
      code: "return_attempt_required",
      message: "Actualiza Negocio para registrar devoluciones con referencia de recepción.",
    });
    return;
  }
  const parsed = schema.safeParse(req.body);
  if (!parsed.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa referencia, cantidad y motivo.");
  const body = parsed.data;
  const order_id = req.params.id;
  const service = attempts(req);
  const result = await req.scope.resolve(Modules.LOCKING).execute(
    "admin-return:" + order_id,
    async () => {
      const summary = await load(req);
      const [previous] = await service.listAdminReturnAttempts(
        { order_id, attempt_id: body.attempt_id },
        { take: 1 },
      );
      if (previous) {
        if (!sameReceipt(previous, body)) {
          return conflict(
            "return_attempt_mismatch",
            "La referencia ya pertenece a otra recepción.",
          );
        }
        const receipt = previous.receipt_id;
        if (!receipt) {
          return conflict(
            "return_attempt_pending",
            "Recepción sin confirmar. Consulta su estado antes de iniciar otra.",
          );
        }
        return { id: receipt, attempt_id: body.attempt_id };
      }
      // A different request key must not bypass an unresolved physical receipt
      // for the same line. The partial unique index is the database backstop.
      const [pending] = await service.listAdminReturnAttempts(
        { order_id, item_id: body.item_id, receipt_id: null },
        { take: 1 },
      );
      if (pending) {
        // A core row can become "received" before stock adjustment finishes.
        // If the workflow or its final ledger write failed, keep it blocked
        // for manual reconciliation rather than risking a second credit.
        return conflict("return_line_pending", "Hay una recepción sin confirmar para esta línea.");
      }
      const line = summary.lines.find((l) => l.id === body.item_id);
      if (!line || body.remaining !== line.remaining || body.quantity > line.remaining)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Cantidad no disponible. Actualiza el pedido.",
        );
      const reservation = await service.createAdminReturnAttempts({
        order_id,
        attempt_id: body.attempt_id,
        item_id: body.item_id,
        quantity: body.quantity,
        expected_remaining: body.remaining,
        reason: body.reason,
        location_id: line.location_id,
        created_by: req.auth_context.actor_id,
      });

      // The durable reservation outlives Redis, client reloads and the workflow
      // retention window. Never automatically re-run a reserved attempt.
      const execution = await receive(req.scope).run({
        context: { transactionId: reservation.id },
        input: {
          ...body,
          location_id: line.location_id,
          created_by: req.auth_context.actor_id,
          order_id,
        },
      });
      const receipt_id = execution.result?.id;
      if (!receipt_id) throw new Error("Return workflow did not produce a receipt");
      await service.updateAdminReturnAttempts({ id: reservation.id, receipt_id });
      return { id: receipt_id, attempt_id: body.attempt_id };
    },
    { timeout: 20 },
  );
  if ("conflict" in result) {
    res.status(409).json(result.conflict);
    return;
  }
  res.json(result);
}
