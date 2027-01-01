/** Spanish message for an AI Studio error from the API; the raw server text is never shown. */
export function aiErrorMessage(cause: unknown, fallback: string) {
  const message = String((cause as { message?: string })?.message ?? "");
  if (message.includes("quota")) return "Se alcanzó el límite mensual de la IA para esta tienda.";
  if (message.includes("busy"))
    return "La IA está muy solicitada en este momento. Espera un minuto y vuelve a intentarlo.";
  if (message.includes("not configured")) return "La IA todavía no está activada en el servidor.";
  if (message.includes("owner"))
    return "La IA está disponible para el propietario y la administración.";
  return fallback;
}
