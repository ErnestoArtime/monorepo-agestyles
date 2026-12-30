import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { storeByOldHandle } from "./store-handle";

/**
 * AG-80: a store invites another. The invitation travels as the inviter's handle in the
 * registration link; when the new store is created it records who invited it in its metadata
 * (`agestyles_referral`). Recording is best effort: a wrong or stale link must never block a
 * registration, so every failure here is swallowed.
 */
const KEY = "agestyles_referral";

type Rules = {
  normalizeReferral(raw: unknown): string | null;
  referralStatusLabel(status: unknown): string;
  referralLink(base: string, handle: string): string;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/referrals") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: { take?: number };
  }): Promise<{ data: Row[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

/** Marks the new store as invited by the store with this handle, when that store is open. */
export async function recordReferral(scope: Scope, newSellerId: string, rawReferral: unknown) {
  try {
    const { normalizeReferral } = await loadRules();
    const handle = normalizeReferral(rawReferral);
    if (!handle) return;
    const { data: inviters } = await graphOf(scope).graph({
      entity: "seller",
      fields: ["id"],
      filters: { handle, status: "open" },
    });
    // The invitation may carry the address the store had before (AG-253).
    const inviter =
      (inviters[0]?.id as string | undefined) ?? (await storeByOldHandle(scope, handle))?.id;
    if (!inviter || inviter === newSellerId) return;
    const { data } = await graphOf(scope).graph({
      entity: "seller",
      fields: ["id", "metadata"],
      filters: { id: newSellerId },
    });
    const seller = data[0];
    if (!seller || seller.metadata?.[KEY]) return;
    await updateSellersWorkflow(scope as MedusaContainer).run({
      input: {
        selector: { id: newSellerId },
        update: {
          metadata: {
            ...(seller.metadata ?? {}),
            [KEY]: { by: inviter, at: new Date().toISOString() },
          },
        },
      },
    });
  } catch {
    // Never block the registration over an invitation.
  }
}

/** The stores this store invited, with only their name and status. */
export async function listReferrals(scope: Scope, sellerId: string, businessWebUrl: string) {
  const { referralStatusLabel, referralLink } = await loadRules();
  const graph = graphOf(scope);
  const { data: me } = await graph.graph({
    entity: "seller",
    fields: ["id", "handle"],
    filters: { id: sellerId },
  });
  const handle = (me[0]?.handle as string | null | undefined) ?? null;
  const { data: sellers } = await graph.graph({
    entity: "seller",
    fields: ["id", "name", "status", "metadata"],
    pagination: { take: 1000 },
  });
  const referred = sellers
    .filter((seller) => (seller.metadata?.[KEY] as { by?: string } | undefined)?.by === sellerId)
    .map((seller) => ({
      name: String(seller.name ?? ""),
      status: String(seller.status ?? ""),
      label: referralStatusLabel(seller.status),
    }));
  return { link: handle ? referralLink(businessWebUrl, handle) : null, referred };
}
