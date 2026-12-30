/** One store as its card in the administration shows it (AG-253). */
export type StoreSummary = {
  status: string;
  handle: string;
  old_handles: string[];
  orders: { open: number; total: number };
  products: number;
  plan: { name: string; ends_at: string | null; expired: boolean } | null;
  whatsapp: string | null;
  has_owner: boolean;
  owner_invite: { email: string; expires_at: string } | null;
  application: { rejected_at: string | null; reason: string | null } | null;
  mine: { is_owner: boolean; runs: boolean; managed: boolean } | null;
};

/** The address Mercur needs for a store without a public email is not one to write to. */
export const publicEmail = (email?: string | null) =>
  email && !email.endsWith(".invalid") ? email : null;
