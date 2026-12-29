import { View } from "react-native";
import { AdminCalendar } from "./admin-calendar";

export type DateRange = { from: string; to: string };
export const NO_RANGE: DateRange = { from: "", to: "" };
export const havanaToday = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Havana" });

/** Two days of Havana's calendar, both included (AG-254). */
export function DateRangePicker({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (value: DateRange) => void;
}) {
  const today = havanaToday();
  return (
    <View style={{ gap: 12 }}>
      <AdminCalendar
        kind="de inicio"
        value={value.from}
        today={today}
        onChange={(from) => onChange({ ...value, from })}
      />
      <AdminCalendar
        kind="de fin"
        value={value.to}
        today={today}
        onChange={(to) => onChange({ ...value, to })}
      />
    </View>
  );
}
