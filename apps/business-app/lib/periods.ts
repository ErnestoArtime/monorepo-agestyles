import { havanaDay } from "@agestyles/domain/havana";

/** `from` and `to` of a period, in whole days of La Habana with today included (AG-252). */
export function periodDays(period: string, now = new Date()) {
  const to = havanaDay(now);
  if (period === "month") return `from=${to.slice(0, 8)}01&to=${to}`;
  const from = new Date(Date.parse(to));
  from.setUTCDate(from.getUTCDate() - (Number(period) - 1));
  return `from=${from.toISOString().slice(0, 10)}&to=${to}`;
}
