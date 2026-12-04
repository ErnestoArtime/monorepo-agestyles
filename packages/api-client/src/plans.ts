import type { Limits, ModuleKey } from "@agestyles/domain/plans";
import type { StoreClient } from "./transport";

export * from "@agestyles/domain/plans";

export type PublicPlan = {
  id: string;
  name: string;
  description: string;
  price_usd: number | null;
  /** Agreed one by one (Empresa): no fixed price to pay alone. */
  custom: boolean;
  modules: ModuleKey[];
  limits: Limits;
  monthly: { usd: number; cup: number | null };
  annual: { usd: number; cup: number | null };
};
export type PublicPlans = {
  plans: PublicPlan[];
  trial: { days: number; modules: ModuleKey[]; limits: Limits } | null;
  referral_months: number;
  cup_rate: number | null;
};

/** The public price list (AG-82); null when it cannot be read, so the page can fall back. */
export async function getPublicPlans(client: StoreClient): Promise<PublicPlans | null> {
  try {
    return await client.fetch<PublicPlans>("/store/agestyles/plans");
  } catch {
    return null;
  }
}
