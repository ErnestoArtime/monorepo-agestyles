/**
 * The days «Análisis» and «Resumen» look at (AG-252): whole days of La Habana, whatever the clock
 * of the phone or the server says, and a previous period that lasts exactly the same.
 */
type Havana = {
  havanaDay: (at?: Date | string) => string;
  havanaMoment: (value: unknown, end?: boolean) => Date | null;
};

const DAY = 86_400_000;
const MAX_DAYS = 366;
const DEFAULT_DAYS = 30;

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** The Monday of the week that day belongs to. */
export const weekStart = (day: string) =>
  addDays(day, -((new Date(Date.parse(day)).getUTCDay() + 6) % 7));

/** `from` and `to` are days («2026-12-27») or, in installed apps, moments of those days. */
export function analyticsPeriod(
  query: { from?: unknown; to?: unknown },
  now: Date,
  { havanaDay, havanaMoment }: Havana,
) {
  const today = havanaDay(now);
  const dayOf = (value: unknown) => {
    if (typeof value !== "string" || !value) return null;
    const at = havanaMoment(value);
    return at && havanaDay(at);
  };
  const midnight = (day: string) => havanaMoment(day)!.getTime();

  const asked = dayOf(query.to) ?? today;
  const toDay = asked > today ? today : asked;
  let fromDay = dayOf(query.from) ?? addDays(toDay, 1 - DEFAULT_DAYS);
  if (fromDay > toDay) fromDay = addDays(toDay, 1 - DEFAULT_DAYS);
  if (fromDay < addDays(toDay, 1 - MAX_DAYS)) fromDay = addDays(toDay, 1 - MAX_DAYS);
  const days = Math.round((Date.parse(toDay) - Date.parse(fromDay)) / DAY) + 1;
  // A day that has not finished is compared with the same hours of the other one.
  const lastDay = toDay === today ? now.getTime() - midnight(toDay) : null;
  const end = (day: string) => new Date(midnight(addDays(day, 1)) - 1);
  const previousTo = addDays(toDay, -days);
  return {
    from: new Date(midnight(fromDay)),
    to: lastDay === null ? end(toDay) : now,
    previousFrom: new Date(midnight(addDays(fromDay, -days))),
    previousTo:
      lastDay === null
        ? end(previousTo)
        : new Date(Math.min(midnight(previousTo) + lastDay, end(previousTo).getTime())),
  };
}
