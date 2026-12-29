export type OverviewDay = {
  day: string;
  orders: number;
  ordered: Record<string, number>;
  collected: Record<string, number>;
};
export type OverviewMetric = "ordered" | "collected" | "orders";

/** The bars of the evolution: one a day, or one for several days when they would not fit. */
export function overviewBars(
  series: OverviewDay[],
  metric: OverviewMetric,
  currency: string,
  most = 31,
) {
  const size = Math.ceil(series.length / most) || 1;
  const bars: { from: string; to: string; value: number }[] = [];
  for (let start = 0; start < series.length; start += size) {
    const days = series.slice(start, start + size);
    const value = days.reduce(
      (sum, day) => sum + (metric === "orders" ? day.orders : (day[metric][currency] ?? 0)),
      0,
    );
    bars.push({ from: days[0].day, to: days[days.length - 1].day, value });
  }
  return { bars, days: size, top: Math.max(0, ...bars.map(({ value }) => value)) };
}
