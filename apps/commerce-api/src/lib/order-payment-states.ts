import type { ManualPaymentsService } from "@agestyles/manual-payments";

/** Up to 100 order ids of a comma separated query value. */
export const orderIds = (value: unknown) =>
  String(value ?? "")
    .split(",")
    .filter((id) => /^order_[A-Za-z0-9]+$/.test(id))
    .slice(0, 100);

/**
 * How the manual payment of each order is going. The last proof decides, but a verified one
 * always wins over a later rejected attempt.
 */
export async function orderPaymentStates(
  service: Pick<ManualPaymentsService, "listManualPayments">,
  ids: string[],
  sellerId?: string,
) {
  if (!ids.length) return [];
  const proofs = (await service.listManualPayments(
    { order_id: ids, ...(sellerId ? { seller_id: sellerId } : {}) },
    { select: ["id", "order_id", "status", "created_at"], order: { created_at: "ASC" } },
  )) as unknown as { order_id: string; status: string }[];
  const byOrder = new Map<string, string>();
  for (const { order_id, status } of proofs) {
    if (byOrder.get(order_id) !== "verified") byOrder.set(order_id, status);
  }
  return [...byOrder].map(([order_id, status]) => ({ order_id, status }));
}
