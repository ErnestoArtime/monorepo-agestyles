/**
 * Invitations to a store's team, as the apps see them (AG-304). The link carries a signed token
 * with who is invited and to which store; reading it here only saves asking for what it already
 * says: the server checks it again.
 */
export type TeamInvite = { email: string; store: string; expired: boolean };

const INVALID = "El enlace no es correcto. Ábrelo entero o pide una invitación nueva.";
const GONE =
  "Esta invitación ya no sirve: ya se usó, la retiraron o te enviaron otra más nueva. Busca el último enlace o pide otra.";
const EXPIRED = "Esta invitación ha caducado. Pide que te la reenvíen.";

/** Null when the token is missing or cut short. */
export function readTeamInvite(token: string | undefined, now = Date.now()): TeamInvite | null {
  try {
    const part = token!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = atob(part);
    const text = decodeURIComponent(
      Array.from(bytes, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""),
    );
    const { email, seller_name: store, exp } = JSON.parse(text) as Record<string, unknown>;
    if (typeof email !== "string" || !email) return null;
    return {
      email,
      store: typeof store === "string" ? store : "",
      expired: typeof exp === "number" && exp * 1000 <= now,
    };
  } catch {
    return null;
  }
}

/** What is wrong with a link before filling in anything, or "" when it can be tried. */
export const inviteLinkProblem = (invite: TeamInvite | null) =>
  !invite ? INVALID : invite.expired ? EXPIRED : "";

const messageOf = (cause: unknown) =>
  String((cause as { message?: unknown } | null)?.message ?? "");

/**
 * Mercur answers in English: why an acceptance was refused, or null when it is another cause.
 * `broken` when the link itself no longer works, whatever is written in the form.
 */
export function acceptProblem(cause: unknown): { text: string; broken: boolean } | null {
  const message = messageOf(cause);
  if (/has expired/i.test(message)) return { text: EXPIRED, broken: true };
  if (/invalid invite token/i.test(message)) return { text: INVALID, broken: true };
  if (/already been accepted|member_?\s?invite.*not found/i.test(message))
    return { text: GONE, broken: true };
  // The password did not open the account and, being there, another cannot be made.
  if (/identity with email already exists/i.test(message))
    return {
      text: "Ese correo ya tiene cuenta en AgeStyles y la contraseña no coincide. Usa la de siempre o recupérala.",
      broken: false,
    };
  if (/different member|member with this email already exists/i.test(message))
    return {
      text: "Esta invitación es para otro correo. Entra con el correo que la recibió.",
      broken: false,
    };
  return null;
}

/** Why somebody could not be invited, or null when it is another cause. */
export const inviteProblem = (cause: unknown) =>
  /already members of the seller/i.test(messageOf(cause))
    ? "Esa persona ya está en el equipo de esta tienda."
    : null;
