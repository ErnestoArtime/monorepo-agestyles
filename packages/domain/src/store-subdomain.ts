/**
 * AG-80: a store's own web address («lacasita» → lacasita.<dominio>). A store only REQUESTS a
 * name; the administration checks that it is free and approves or rejects it, and nothing goes
 * live until the domain's DNS is ready. Pure rules shared by the API (validation and review) and
 * the apps (forms and labels).
 */

export class SubdomainError extends Error {}

export const SUBDOMAIN_STATUSES = ["pending", "approved", "rejected"] as const;
export type SubdomainStatus = (typeof SUBDOMAIN_STATUSES)[number];

export type SubdomainRecord = {
  requested: string;
  status: SubdomainStatus;
  /** Why it was rejected, shown to the store. */
  reason: string | null;
  requested_at: string;
  decided_at: string | null;
};

/** Names that identify the platform itself or that a visitor could mistake for it. */
export const RESERVED_SUBDOMAINS = [
  "www",
  "api",
  "admin",
  "administracion",
  "app",
  "negocio",
  "negocios",
  "tienda",
  "tiendas",
  "catalogo",
  "mail",
  "correo",
  "smtp",
  "imap",
  "ftp",
  "dns",
  "ns1",
  "ns2",
  "cdn",
  "static",
  "media",
  "assets",
  "img",
  "blog",
  "ayuda",
  "soporte",
  "support",
  "help",
  "status",
  "login",
  "registro",
  "pagos",
  "pago",
  "seguridad",
  "agestyles",
  "eav-labs",
  "medusa",
  "mercur",
  "localhost",
  "test",
  "prueba",
  "demo",
] as const;

/** «La Casita» → «la-casita»: lower case, no accents, spaces and underscores as hyphens. */
export function normalizeSubdomain(raw: unknown): string {
  const name = String(raw ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-");
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/.test(name) || name.includes("--")) {
    throw new SubdomainError(
      "El nombre debe tener de 3 a 30 letras o números; puede llevar guiones en medio.",
    );
  }
  if (/^\d+$/.test(name)) {
    throw new SubdomainError("El nombre no puede ser solo números.");
  }
  if ((RESERVED_SUBDOMAINS as readonly string[]).includes(name)) {
    throw new SubdomainError("Ese nombre está reservado por la plataforma. Elige otro.");
  }
  return name;
}

/** What is stored, tolerating anything: an unreadable value is «no request». */
export function readSubdomain(stored: unknown): SubdomainRecord | null {
  if (!stored || typeof stored !== "object") return null;
  const raw = stored as Record<string, unknown>;
  if (typeof raw.requested !== "string" || !raw.requested) return null;
  const status = (SUBDOMAIN_STATUSES as readonly string[]).includes(String(raw.status))
    ? (raw.status as SubdomainStatus)
    : "pending";
  return {
    requested: raw.requested,
    status,
    reason: typeof raw.reason === "string" && raw.reason ? raw.reason : null,
    requested_at: typeof raw.requested_at === "string" ? raw.requested_at : "",
    decided_at: typeof raw.decided_at === "string" ? raw.decided_at : null,
  };
}

/** A store with an approved name keeps it: changing it is the administration's job. */
export function canRequestSubdomain(current: SubdomainRecord | null): boolean {
  return current?.status !== "approved";
}

export function subdomainStatusLabel(status: unknown): string {
  if (status === "approved") return "Aprobado";
  if (status === "rejected") return "Rechazado";
  return "En revisión";
}

/** «lacasita» on «tiendas.ejemplo.com» → «lacasita.tiendas.ejemplo.com»; null without a domain. */
export function subdomainHost(name: string, domain: string | null | undefined): string | null {
  const base = String(domain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^\*?\.?/, "")
    .replace(/\/.*$/, "");
  return base ? `${name}.${base}` : null;
}

/**
 * The other way round (AG-125): «lacasita.tiendas.ejemplo.com» on «tiendas.ejemplo.com» →
 * «lacasita». Null for the bare domain, deeper levels, reserved or malformed names, so only a
 * single valid store label is ever looked up.
 */
export function subdomainFromHost(
  host: string | null | undefined,
  domain: string | null | undefined,
): string | null {
  const base = subdomainHost("x", domain)?.slice(2);
  const name = String(host ?? "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  if (!base || !name.endsWith(`.${base}`)) return null;
  const label = name.slice(0, -(base.length + 1));
  if (!label || label.includes(".")) return null;
  try {
    return normalizeSubdomain(label) === label ? label : null;
  } catch {
    return null;
  }
}

export type SubdomainDecision =
  { decision: "approve"; reason: null } | { decision: "reject"; reason: string };

/** The administration's answer: approving needs nothing, rejecting needs a reason. */
export function parseSubdomainDecision(body: unknown): SubdomainDecision {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (raw.decision === "approve") return { decision: "approve", reason: null };
  if (raw.decision === "reject") {
    const reason = String(raw.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 200) {
      throw new SubdomainError("Explica el motivo del rechazo (3 a 200 caracteres).");
    }
    return { decision: "reject", reason };
  }
  throw new SubdomainError("Elige aprobar o rechazar.");
}

/**
 * Whether `name` is free for `sellerId` among the other stores' requests. A pending or approved
 * request holds the name; a rejected one frees it. The same store may keep asking for its own.
 */
export function subdomainConflicts(
  name: string,
  sellerId: string,
  others: readonly { seller_id: string; record: SubdomainRecord | null }[],
): string[] {
  return others
    .filter(
      (other) =>
        other.seller_id !== sellerId &&
        other.record?.requested === name &&
        other.record.status !== "rejected",
    )
    .map((other) => other.seller_id);
}
