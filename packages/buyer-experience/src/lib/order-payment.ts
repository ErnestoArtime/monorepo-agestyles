import type {
  ManualPaymentMethod,
  ManualPaymentSubmission,
  OrderSettlement,
} from "@agestyles/api-client/manual-payments";

export function preparePaymentProof(
  order: { total: number; currency_code: string },
  settlement: OrderSettlement | null,
  method: ManualPaymentMethod,
  reference: string,
  image?: string,
): ManualPaymentSubmission | { error: string } {
  if (!reference.trim()) {
    return {
      error:
        method === "cash"
          ? "Escribe a quién pagaste y cuándo."
          : "Escribe la referencia que te dio el banco o la tienda.",
    };
  }
  const payment = {
    reference: reference.trim(),
    amount: (
      Math.round((settlement ? settlement.amount : Number(order.total)) * 100) / 100
    ).toFixed(2),
    currency_code: settlement ? "cup" : order.currency_code,
  };
  if (image) return { ...payment, method, receipt_image_base64: image };
  if (method === "cash") return { ...payment, method };
  return { error: "Adjunta una imagen del comprobante." };
}
