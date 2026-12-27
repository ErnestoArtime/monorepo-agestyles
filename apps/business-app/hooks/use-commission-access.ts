import { useEffect, useState } from "react";
import { useBusiness } from "../context/business-context";
import { COMMISSIONS } from "../lib/commissions";

/** One answer per store and person while the app runs. */
const known = new Map<string, boolean>();

/**
 * Whether «Comisiones» has anything for this person: the owner, the store's administration and
 * its sales agents. For the rest it opened a page saying it was not for them (AG-203).
 */
export function useCommissionAccess(): boolean {
  const { seller, member, request } = useBusiness();
  const manager = Boolean(member?.is_owner || member?.role_id === "role_seller_administration");
  const key = seller && member ? `${seller.id}:${member.id}` : null;
  const [agent, setAgent] = useState(false);
  useEffect(() => {
    if (!key || manager) return;
    setAgent(known.get(key) ?? false);
    if (known.has(key)) return;
    let live = true;
    void request<{ own_agent_id: string | null }>(COMMISSIONS.agents)
      .then(({ own_agent_id }) => {
        known.set(key, Boolean(own_agent_id));
        if (live) setAgent(Boolean(own_agent_id));
      })
      // Outside the plan the row stays hidden too: only managers can change the plan.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key, manager, request]);
  return manager || agent;
}
