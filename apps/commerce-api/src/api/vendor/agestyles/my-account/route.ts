import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { updateMemberWorkflow } from "@mercurjs/core/workflows";
import { parseName } from "../../../../lib/my-account";

/** The name of the signed-in person, only theirs (AG-257). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const memberId = req.auth_context?.actor_id;
  if (!memberId || req.auth_context.actor_type !== "member")
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  const update = parseName(req.body);
  await updateMemberWorkflow(req.scope).run({ input: { selector: { id: memberId }, update } });
  res.json({ member: update });
}
