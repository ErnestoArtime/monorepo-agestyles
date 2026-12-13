import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "../../../../../lib/notifications";
import type { ManualPaymentsService } from "@agestyles/manual-payments";

/**
 * Route-level shape for a rejection. The 3–240 character range mirrors
 * `validateRejectionReason` in `@agestyles/manual-payments`; the service
 * validation stays authoritative downstream.
 */
const rejectBodySchema = z.object({
  reason: z.string().trim().min(3).max(240),
});

/** Rejecting requires a reason: the buyer must know why the proof failed. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const parsed = rejectBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
    );
  }
  const body = parsed.data;

  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  const { payment: rejected, changed } = await service.reviewPayment(
    req.params.id,
    req.auth_context.actor_id,
    { status: "rejected", reason: body.reason },
  );
  if (changed) {
    await emitAgestylesEventSafely(req.scope, AGESTYLES_EVENTS.PAYMENT_REJECTED, {
      payment_id: rejected.id,
      order_id: rejected.order_id,
    });
  }
  res.json({ manual_payment: rejected });
}
