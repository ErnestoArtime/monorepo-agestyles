import type { ManualPaymentsService } from "@agestyles/manual-payments";

type Proof = {
  order_id: string;
  status: string;
  method?: string;
  reviewed_by?: string | null;
  reviewed_at?: string | Date | null;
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
    {
      select: ["id", "order_id", "status", "method", "reviewed_by", "reviewed_at", "created_at"],
      order: { created_at: "ASC" },
    },
  )) as unknown as Proof[];
  const byOrder = new Map<string, Proof>();
  for (const proof of proofs) {
    if (byOrder.get(proof.order_id)?.status !== "verified") byOrder.set(proof.order_id, proof);
  }
  return [...byOrder.values()].map(
    ({ order_id, status, method, reviewed_by: member, reviewed_at: at }) => ({
      order_id,
      status,
      // Only what a store recorded says who did it (AG-208); the administration's reviews do not.
      ...(status === "verified" && member?.startsWith("mem_")
        ? { collected: { member, method, at } }
        : {}),
    }),
  );
}

/** Puts the person's name where the record keeps their id. */
export async function withCollectorNames(
  query: Graph,
  states: Awaited<ReturnType<typeof orderPaymentStates>>,
) {
  const ids = [
    ...new Set(states.flatMap(({ collected }) => (collected ? [collected.member] : []))),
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
  return states.map(({ collected, ...state }) => ({
    ...state,
    ...(collected
      ? {
          collected: {
            by: names.get(collected.member) ?? "Una persona del equipo",
            method: collected.method,
            at: collected.at,
          },
        }
      : {}),
  }));
}
