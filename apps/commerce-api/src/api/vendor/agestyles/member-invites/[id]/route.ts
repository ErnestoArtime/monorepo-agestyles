import type { MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { deleteMemberInviteWorkflow, resendMemberInviteWorkflow } from "@mercurjs/core/workflows";
import { managedTeam, sellerModule, type MemberRequest } from "../../../../../lib/member-invites";

/** An open invitation of the selected store; another store's one does not exist here. */
async function openInvite(req: MemberRequest) {
  const sellerId = managedTeam(req);
  const [invite] = await sellerModule(req).listMemberInvites({
    id: req.params.id,
    seller_id: sellerId,
    accepted: false,
  });
  if (!invite)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa invitación ya no está pendiente.");
  return { invite_id: invite.id, seller_id: sellerId };
}

/** Sends the invitation again, with a new link and a new deadline (AG-203). */
export async function POST(req: MemberRequest, res: MedusaResponse) {
  await resendMemberInviteWorkflow(req.scope).run({ input: await openInvite(req) });
  res.json({ sent: true });
}

/** Withdraws it: its link stops working (AG-203). */
export async function DELETE(req: MemberRequest, res: MedusaResponse) {
  await deleteMemberInviteWorkflow(req.scope).run({ input: await openInvite(req) });
  res.json({ deleted: true });
}
