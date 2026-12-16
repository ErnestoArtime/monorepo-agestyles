/** «hoy 21:40», «ayer 09:15» or «12 dic 21:40»: the date a copy is from, in the buyer's words. */
export function copyDateLabel(at: number, now = new Date()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const days = Math.round((day(now).getTime() - day(date).getTime()) / 86_400_000);
  if (days === 0) return `hoy ${time}`;
  if (days === 1) return `ayer ${time}`;
  const label = date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  return `${label.replace(".", "")} ${time}`;
}
