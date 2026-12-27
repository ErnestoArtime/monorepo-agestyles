import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";

/**
 * Invitations to a store's team (AG-203). Mercur keeps one open invitation per person and store,
 * and an expired one still counts: that person could never be invited again.
 */
export type MemberInvite = {
  id: string;
  email: string;
  seller_id: string;
  accepted: boolean;
  expires_at: string | Date;
};
type SellerModule = {
  listMemberInvites(filters: Record<string, unknown>): Promise<MemberInvite[]>;
  deleteMemberInvites(ids: string[]): Promise<void>;
};
export type MemberRequest = MedusaRequest & {
  auth_context?: { actor_id?: string };
  seller_context?: { seller_id?: string };
  permissions?: { members?: string };
  permissions_enforced?: boolean;
};

export const sellerModule = (req: MemberRequest) => req.scope.resolve<SellerModule>("seller");

/** The selected store, when this member manages its team. */
export function managedTeam(req: MemberRequest): string {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (req.permissions_enforced !== true || req.permissions?.members !== "manage")
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite administrar el equipo.");
  return sellerId;
}

/** Before inviting: an expired invitation gives way, and one still open says so. */
export async function renewableInvite(
  req: MemberRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  try {
    const sellerId = managedTeam(req);
    const email = (req.body as { email?: unknown } | undefined)?.email;
    if (typeof email === "string" && email.trim()) {
      const service = sellerModule(req);
      const [open] = await service.listMemberInvites({
        seller_id: sellerId,
        email: email.trim().toLowerCase(),
        accepted: false,
      });
      if (open && new Date(open.expires_at) > new Date())
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Esa persona ya tiene una invitación sin aceptar. Puedes reenviársela desde la lista.",
        );
      if (open) await service.deleteMemberInvites([open.id]);
    }
    next();
  } catch (error) {
    next(error);
  }
}
