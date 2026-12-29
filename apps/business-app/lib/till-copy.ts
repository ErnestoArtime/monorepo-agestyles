import { COMMISSIONS, type SalesAgent } from "./commissions";
import type { SaleCustomer } from "./customers";
import type { SaleOffer, TillCopy } from "./offline-store";

type Request = <T>(path: string) => Promise<T>;
type Agent = Pick<SalesAgent, "id" | "member_email" | "code">;

/** Everything the till needs to sell, as it is now in the store. */
export async function fetchTill(
  request: Request,
): Promise<Omit<TillCopy, "agents"> & { agents: Agent[] }> {
  const [catalog, who, locationData, rates] = await Promise.all([
    request<{ offers: SaleOffer[]; customers?: SaleCustomer[] }>(
      COMMISSIONS.sales + "?view=catalog",
    ),
    request<{ sales_agents: SalesAgent[]; is_manager: boolean; own_agent_id: string | null }>(
      COMMISSIONS.agents,
    ),
    request<{ stock_locations: { id: string; name?: string }[] }>(
      "/vendor/stock-locations?limit=50&fields=id,name",
    ).catch((cause: { status?: number }) => {
      // A sales agent's role may not read the warehouses; the products say where they are.
      if (cause.status !== 403) throw cause;
      return null;
    }),
    // Only for the approximate total: selling does not depend on it.
    request<{ effective: { rate: number } | null; settings: { rounding: number } }>(
      "/vendor/agestyles/currency",
    ).catch(() => null),
  ]);
  if (!catalog.offers) throw new Error();
  const known = [...new Set(catalog.offers.flatMap(({ available }) => Object.keys(available)))];
  return {
    saved_at: new Date().toISOString(),
    offers: catalog.offers,
    customers: catalog.customers ?? [],
    agents: who.is_manager
      ? who.sales_agents.filter((agent) => agent.active && agent.id !== who.own_agent_id)
      : [],
    locations:
      locationData?.stock_locations ??
      known.map((id, index) => ({
        id,
        name: known.length > 1 ? `Almacén ${index + 1}` : "Almacén",
      })),
    currency: rates?.effective
      ? { rate: rates.effective.rate, rounding: rates.settings.rounding }
      : null,
  };
}

/** What of it stays on the phone. */
export const toCopy = (till: Awaited<ReturnType<typeof fetchTill>>): TillCopy => ({
  ...till,
  agents: till.agents.map(({ id, code }) => ({ id, code })),
});
