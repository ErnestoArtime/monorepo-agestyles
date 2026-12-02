/**
 * AG-80: one store inviting another. The invitation is the inviter's public store address
 * (its handle), so there is nothing new to memorize or leak. Pure rules shared by the API and
 * the apps. No reward is defined here: that is a product decision pending with the plans.
 */

/** The handle a registration link carries, or null when it is empty or not a valid handle. */
export function normalizeReferral(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const handle = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,60}$/.test(handle) ? handle : null;
}

/** The link a store shares to invite another business to open its store. */
export function referralLink(businessWebUrl: string, handle: string): string {
  return `${businessWebUrl.replace(/\/+$/, "")}/alta-negocio?ref=${encodeURIComponent(handle)}`;
}

const STATUS_LABEL: Record<string, string> = {
  pending_approval: "En revisión",
  open: "Tienda abierta",
  suspended: "Suspendida",
  terminated: "Cerrada",
};

/** Spanish label of a referred store's status; unknown values read as «En revisión». */
export function referralStatusLabel(status: unknown): string {
  return STATUS_LABEL[String(status)] ?? "En revisión";
}

export type ReferredStore = { name: string; status: string; label: string };
