import { MedusaError, Modules } from "@medusajs/framework/utils";
import { acceptMemberInviteWorkflow } from "@mercurjs/core/workflows";

/**
 * Only the invited email accepts an invitation (AG-203): anyone who got hold of the link could
 * join the store with an account of their own.
 */
acceptMemberInviteWorkflow.hooks.validate(async ({ input, invite }, { container }) => {
  const identities = await container
    .resolve(Modules.AUTH)
    .listProviderIdentities({ auth_identity_id: input.auth_identity_id });
  const email = invite.email.trim().toLowerCase();
  if (!identities.some(({ entity_id }) => entity_id.trim().toLowerCase() === email))
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Esta invitación se envió a otro correo. Entra con el correo que la recibió.",
    );
});
