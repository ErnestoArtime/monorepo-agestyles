import type { Context } from "@medusajs/framework/types";
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import ManualPayment from "./models/manual-payment";
import {
  ManualPaymentValidationError,
  validateManualPaymentInput,
  validateRejectionReason,
  type ManualPaymentInput,
  type ManualPaymentMethod,
} from "./validation";

export type ManualPaymentStatus = "pending" | "verified" | "rejected";

export type ManualPaymentRecord = {
  id: string;
  order_id: string;
  order_group_id: string | null;
  customer_id: string;
  seller_id: string | null;
  amount: number;
  currency_code: string;
  method: ManualPaymentMethod;
  reference: string;
  receipt_url: string | null;
  has_receipt_image: boolean;
  notes: string | null;
  status: ManualPaymentStatus;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  rejection_reason: string | null;
  /** A verified payment that was undone (AG-251): it stays as rejected, with who did it. */
  voided_by: string | null;
  voided_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

// Keep the attachment bytes out of every queue, buyer list and review response.
const PAYMENT_FIELDS = [
  "id",
  "order_id",
  "order_group_id",
  "customer_id",
  "seller_id",
  "amount",
  "currency_code",
  "method",
  "reference",
  "receipt_url",
  "has_receipt_image",
  "notes",
  "status",
  "reviewed_by",
  "reviewed_at",
  "rejection_reason",
  "voided_by",
  "voided_at",
  "created_at",
  "updated_at",
] satisfies (keyof ManualPaymentRecord)[];

function paymentSummary(record: unknown): ManualPaymentRecord {
  const source = record as ManualPaymentRecord;
  return Object.fromEntries(PAYMENT_FIELDS.map((key) => [key, source[key]])) as ManualPaymentRecord;
}

function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
}

function notFound(message: string): never {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, message);
}

function notAllowed(message: string): never {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
}

/** Why a proof is no longer the one to review: the buyer sent another in its place (AG-255). */
export const REPLACED_REASON = "El comprador lo sustituyó por otro comprobante.";

/**
 * Manual payment proofs.
 *
 * The order total and currency remain Medusa's. This service only stores what
 * the buyer claims to have paid and the administrator's decision, so a retry
 * or a double click can never create two open proofs for the same order.
 */
class ManualPaymentsService extends MedusaService({ ManualPayment }) {
  @InjectTransactionManager()
  async submitPayment(
    raw: unknown,
    receiptImage?: string,
    /** The buyer's own proof still in review that this one takes the place of; it stays as history. */
    replaces?: string | null,
    @MedusaContext() context: Context = {},
  ): Promise<ManualPaymentRecord> {
    const input = this.runValidation(() => validateManualPaymentInput(raw));

    // Serialize submissions, including orders with no seller (NULL in the partial index).
    // The order lock also keeps cancellation from racing the route's initial check.
    const manager = context.transactionManager as {
      flush(): Promise<void>;
      execute(sql: string, values: string[]): Promise<{ status: string }[]>;
    };
    // The proof before the order, as `reviewPayment` does, so both cannot wait for each other.
    if (replaces) {
      const [old] = await manager.execute(
        `select status from agestyles_manual_payment
          where id = ? and order_id = ? and customer_id = ? and deleted_at is null for update`,
        [replaces, input.order_id, input.customer_id],
      );
      if (!old) notFound("No se encontró el comprobante.");
      if (old.status !== "pending") notAllowed("El comprobante anterior ya no está en revisión.");
    }
    const [order] = await manager.execute(
      'select status from "order" where id = ? and deleted_at is null for update',
      [input.order_id],
    );
    if (!order) notFound("No se encontró el pedido.");
    if (order.status === "canceled") notAllowed("Este pedido está cancelado.");
    if (replaces) {
      await this.updateManualPayments(
        {
          id: replaces,
          status: "rejected",
          reviewed_by: input.customer_id,
          reviewed_at: new Date(),
          rejection_reason: REPLACED_REASON,
        },
        context,
      );
      // Only one proof can be in review: the old one has to leave before the new one is written.
      await manager.flush();
    }

    const existing = await this.listManualPayments(
      { order_id: input.order_id, status: ["pending", "verified"] },
      { select: ["id"], take: 1 },
      context,
    );
    if (existing.length) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        `Order ${input.order_id} already has a pending or verified payment proof.`,
      );
    }

    const created = await this.createManualPayments(
      {
        ...input,
        status: "pending",
        receipt_image: receiptImage ?? null,
        has_receipt_image: Boolean(receiptImage),
      } as unknown as Record<string, unknown>,
      context,
    );
    // Database-generated timestamps are available only after flushing the transaction.
    await manager.flush();
    const saved = await this.retrieveManualPayment(created.id, { select: PAYMENT_FIELDS }, context);
    return paymentSummary(saved);
  }

  // The transaction spans the status read and the Medusa write, even across API replicas.
  @InjectTransactionManager()
  async reviewPayment(
    paymentId: string,
    reviewedBy: string,
    decision: { status: "verified" } | { status: "rejected"; reason: string },
    @MedusaContext() context: Context = {},
  ): Promise<{ payment: ManualPaymentRecord; changed: boolean }> {
    const manager = context.transactionManager as {
      execute(sql: string, values: string[]): Promise<{ status: string; order_id: string }[]>;
    };
    const [proof] = await manager.execute(
      "select status, order_id from agestyles_manual_payment where id = ? and deleted_at is null for update",
      [paymentId],
    );
    if (!proof) notFound(`Payment proof ${paymentId} was not found.`);
    if (proof.status === decision.status) {
      const current = await this.retrieveManualPayment(
        paymentId,
        { select: PAYMENT_FIELDS },
        context,
      );
      return { payment: paymentSummary(current), changed: false };
    }
    if (proof.status !== "pending") notAllowed("El comprobante ya tiene otra decisión.");
    if (typeof reviewedBy !== "string" || !reviewedBy.trim()) invalid("reviewedBy is required.");
    if (decision.status !== "verified" && decision.status !== "rejected")
      invalid("Invalid decision.");
    if (decision.status === "verified") {
      // Cancellation can race with the route's amount check. Never write to the core table.
      const [order] = await manager.execute(
        'select status, id as order_id from "order" where id = ? and deleted_at is null for share',
        [proof.order_id],
      );
      if (!order) notFound("No se encontró el pedido.");
      if (order.status === "canceled") notAllowed("Este pedido está cancelado.");
    }
    const updated = await this.updateManualPayments(
      {
        id: paymentId,
        status: decision.status,
        reviewed_by: reviewedBy.trim(),
        reviewed_at: new Date(),
        rejection_reason:
          decision.status === "rejected"
            ? this.runValidation(() => validateRejectionReason(decision.reason))
            : null,
      },
      context,
    );
    return { payment: paymentSummary(updated), changed: true };
  }

  /**
   * Undoes a verified payment, keeping it with its reason (AG-251). It ends as «rejected», which
   * every reader already treats as not paid; `reviewed_by` still says who had confirmed it.
   */
  @InjectTransactionManager()
  async voidPayment(
    paymentId: string,
    voidedBy: string,
    reason: string,
    @MedusaContext() context: Context = {},
  ): Promise<{ payment: ManualPaymentRecord; changed: boolean }> {
    const manager = context.transactionManager as {
      execute(sql: string, values: string[]): Promise<{ status: string; voided_at: unknown }[]>;
    };
    const [payment] = await manager.execute(
      "select status, voided_at from agestyles_manual_payment where id = ? and deleted_at is null for update",
      [paymentId],
    );
    if (!payment) notFound(`Payment proof ${paymentId} was not found.`);
    if (payment.voided_at) {
      const current = await this.retrieveManualPayment(
        paymentId,
        { select: PAYMENT_FIELDS },
        context,
      );
      return { payment: paymentSummary(current), changed: false };
    }
    if (payment.status !== "verified") notAllowed("Solo se puede anular un cobro confirmado.");
    if (typeof voidedBy !== "string" || !voidedBy.trim()) invalid("voidedBy is required.");
    const updated = await this.updateManualPayments(
      {
        id: paymentId,
        status: "rejected",
        rejection_reason: this.runValidation(() => validateRejectionReason(reason)),
        voided_by: voidedBy.trim(),
        voided_at: new Date(),
      },
      context,
    );
    return { payment: paymentSummary(updated), changed: true };
  }

  async retrievePayment(paymentId: string): Promise<ManualPaymentRecord> {
    const payment = await this.retrieveManualPayment(paymentId, { select: PAYMENT_FIELDS }).catch(
      () => null,
    );
    if (!payment) notFound(`Payment proof ${paymentId} was not found.`);
    return payment as unknown as ManualPaymentRecord;
  }

  async retrieveReceiptImage(paymentId: string): Promise<string | null> {
    const payment = await this.retrieveManualPayment(paymentId, { select: ["receipt_image"] });
    return payment.receipt_image ?? null;
  }

  async listForOrder(orderId: string): Promise<ManualPaymentRecord[]> {
    const payments = await this.listManualPayments(
      { order_id: orderId },
      { order: { created_at: "DESC" }, select: PAYMENT_FIELDS },
    );
    return payments as unknown as ManualPaymentRecord[];
  }

  async listByStatus(status?: ManualPaymentStatus): Promise<ManualPaymentRecord[]> {
    const payments = await this.listManualPayments(status ? { status } : {}, {
      order: { created_at: "ASC" },
      select: PAYMENT_FIELDS,
    });
    return payments as unknown as ManualPaymentRecord[];
  }

  private runValidation<T>(fn: () => T): T {
    try {
      return fn();
    } catch (error) {
      if (error instanceof ManualPaymentValidationError) {
        invalid(error.message);
      }
      throw error;
    }
  }
}

export type { ManualPaymentInput };
export default ManualPaymentsService;
