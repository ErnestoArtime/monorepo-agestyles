import type { ManualPaymentsService } from "@agestyles/manual-payments";

type Proof = {
  id: string;
  order_id: string;
  status: string;
  method?: string;
  amount?: number | string;
  currency_code?: string;
  reference?: string;
  notes?: string | null;
  receipt_url?: string | null;
  has_receipt_image?: boolean;
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | Date | null;
  voided_by?: string | null;
  voided_at?: string | Date | null;
  created_at?: string | Date;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, string | null>[] }>;
};

/** Up to 100 order ids of a comma separated query value. */
export const orderIds = (value: unknown) =>
  String(value ?? "")
    .split(",")
    .filter((id) => /^order_[A-Za-z0-9]+$/.test(id))
    .slice(0, 100);

type Decision = { member: string; reason?: string | null; at?: string | Date | null };
type PaymentState = {
  order_id: string;
  status: string;
  payment: Record<string, unknown>;
  collected?: { member: string; method?: string; at?: string | Date | null };
  /** Who did not find the money, and why. */
  rejected?: Decision;
  /** Who undid a payment already recorded, and why (AG-251). */
  voided?: Decision;
};

const FIELDS = [
  "id",
  "order_id",
  "status",
  "method",
  "amount",
  "currency_code",
  "reference",
  "notes",
  "receipt_url",
  "has_receipt_image",
  "rejection_reason",
  "reviewed_by",
  "reviewed_at",
  "voided_by",
  "voided_at",
  "created_at",
];

/**
 * How the manual payment of each order is going. The last proof decides, but a verified one
 * always wins over a later rejected attempt. The money goes straight to the store, so it reads the
 * whole proof to look for it in its account (AG-251).
 */
export async function orderPaymentStates(
  service: Pick<ManualPaymentsService, "listManualPayments">,
  ids: string[],
  sellerId?: string,
): Promise<PaymentState[]> {
  if (!ids.length) return [];
  const proofs = (await service.listManualPayments(
    { order_id: ids, ...(sellerId ? { seller_id: sellerId } : {}) },
    { select: FIELDS, order: { created_at: "ASC" } },
  )) as unknown as Proof[];
  const byOrder = new Map<string, Proof>();
  for (const proof of proofs) {
    if (byOrder.get(proof.order_id)?.status !== "verified") byOrder.set(proof.order_id, proof);
  }
  return [...byOrder.values()].map((proof) => ({
    order_id: proof.order_id,
    status: proof.status,
    payment: {
      id: proof.id,
      amount: Number(proof.amount),
      currency_code: proof.currency_code,
      method: proof.method,
      reference: proof.reference,
      notes: proof.notes ?? null,
      receipt_url: proof.receipt_url ?? null,
      has_receipt_image: Boolean(proof.has_receipt_image),
      sent_at: proof.created_at,
    },
    // Only what a store recorded says who did it (AG-208); the administration's reviews do not.
    ...(proof.status === "verified" && proof.reviewed_by?.startsWith("mem_")
      ? { collected: { member: proof.reviewed_by, method: proof.method, at: proof.reviewed_at } }
      : {}),
    ...(proof.voided_at
      ? {
          voided: {
            member: proof.voided_by ?? "",
            reason: proof.rejection_reason,
            at: proof.voided_at,
          },
        }
      : proof.status === "rejected"
        ? {
            rejected: {
              member: proof.reviewed_by ?? "",
              reason: proof.rejection_reason,
              at: proof.reviewed_at,
            },
          }
        : {}),
  }));
}

/** Puts the person's name where the record keeps their id. */
export async function withCollectorNames(query: Graph, states: PaymentState[]) {
  const ids = [
    ...new Set(
      states
        .flatMap(({ collected, rejected, voided }) => [collected, rejected, voided])
        .flatMap((act) => (act?.member.startsWith("mem_") ? [act.member] : [])),
    ),
  ];
  const { data } = ids.length
    ? await query.graph({
        entity: "member",
        fields: ["id", "email", "first_name", "last_name"],
        filters: { id: ids },
      })
    : { data: [] };
  const names = new Map(
    data.map((person) => [
      person.id,
      [person.first_name, person.last_name].filter(Boolean).join(" ") || person.email,
    ]),
  );
  const by = <T extends { member: string }>({ member, ...act }: T) => ({
    by: member.startsWith("mem_")
      ? (names.get(member) ?? "Una persona del equipo")
      : "La administración de AgeStyles",
    ...act,
  });
  return states.map(({ collected, rejected, voided, ...state }) => ({
    ...state,
    ...(collected ? { collected: by(collected) } : {}),
    ...(rejected ? { rejected: by(rejected) } : {}),
    ...(voided ? { voided: by(voided) } : {}),
  }));
}
