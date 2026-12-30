import { acceptMemberInviteWorkflow } from "@mercurjs/core/workflows";
import { OWNER_INVITE_KEY, teams, wronglyOwner } from "../../lib/store-membership";

/** In a store without owner, Mercur would give it to the first person who joins the team. */
acceptMemberInviteWorkflow.hooks.memberInviteAccepted(async ({ member, invite }, { container }) => {
  const [membership] = await teams(container).listSellerMembers({
    seller_id: invite.seller_id,
    member_id: member.id,
  });
  if (!membership?.is_owner) return;
  const waiting = await teams(container).listMemberInvites({
    seller_id: invite.seller_id,
    accepted: false,
  });
  const reserved = waiting.some(
    ({ id, metadata }) => id !== invite.id && metadata?.[OWNER_INVITE_KEY],
  );
  if (wronglyOwner(invite as Parameters<typeof wronglyOwner>[0], reserved))
    await teams(container).updateSellerMembers([{ id: membership.id, is_owner: false }]);
});
