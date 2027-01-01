import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Button } from "@agestyles/ui-native";
import { calendarMonth } from "../lib/admin-choices";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";

const months = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
function dateLabel(date: string) {
  const [year, m, day] = date.split("-");
  return (day ? Number(day) + " de " : "") + months[Number(m) - 1] + " de " + year;
}

/** Work in civil dates throughout. The assignment API interprets them in Havana. */
export function AdminCalendar({
  value,
  today,
  onChange,
  kind = "de fin",
}: {
  value: string;
  today: string;
  onChange: (day: string) => void;
  /** Which date it is: «fecha de fin», «fecha de vuelta». */
  kind?: string;
}) {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const [open, setOpen] = useState(false);
  const [month, show] = useState((value || today).slice(0, 7));
  const { previous, next, days, offset } = calendarMonth(month);
  function choose(day: string) {
    onChange(day);
    setOpen(false);
  }
  return (
    // A month is easier to read, and to hit, at its own size than as wide as the page.
    <View style={[{ gap: 8 }, isWideWeb && { width: 320, maxWidth: "100%" }]}>
      <Button
        title={value ? dateLabel(value) : `Elegir fecha ${kind}`}
        variant="secondary"
        onPress={() => {
          show((value || today).slice(0, 7));
          setOpen(!open);
        }}
      />
      {open ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            {[previous, month, next].map((m, index) =>
              index === 1 ? (
                <Text
                  key={m}
                  style={{ flex: 1, color: theme.text, textAlign: "center", fontWeight: "600" }}
                >
                  {dateLabel(month)}
                </Text>
              ) : (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityLabel={index ? "Mes siguiente" : "Mes anterior"}
                  style={{ width: 44, minHeight: 44, justifyContent: "center" }}
                  onPress={() => show(m)}
                >
                  <Text style={{ textAlign: "center", color: theme.action, fontSize: 26 }}>
                    {index ? "›" : "‹"}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
          <View style={{ flexDirection: "row" }}>
            {["L", "M", "X", "J", "V", "S", "D"].map((d) => (
              <Text key={d} style={{ flex: 1, color: theme.muted, textAlign: "center" }}>
                {d}
              </Text>
            ))}
          </View>
          {Array.from({ length: Math.ceil((offset + days) / 7) }, (_, week) => (
            <View key={week} style={{ flexDirection: "row" }}>
              {Array.from({ length: 7 }, (_, i) => {
                const d = week * 7 + i - offset + 1;
                if (d < 1 || d > days) return <View key={i} style={{ flex: 1 }} />;
                const date = month + "-" + String(d).padStart(2, "0");
                const active = date === value;
                return (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={dateLabel(date)}
                    accessibilityState={{ selected: active }}
                    onPress={() => choose(date)}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      justifyContent: "center",
                      borderRadius: 10,
                      backgroundColor: active ? theme.action : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        textAlign: "center",
                        color: active ? theme.onAction : date === today ? theme.action : theme.text,
                        fontWeight: date === today ? "700" : "400",
                      }}
                    >
                      {d}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Button title="Hoy" variant="secondary" onPress={() => choose(today)} />
        </View>
      ) : null}
      {value ? (
        <Button title={`Quitar fecha ${kind}`} variant="secondary" onPress={() => choose("")} />
      ) : (
        <Text style={{ color: theme.muted }}>Sin fecha {kind}</Text>
      )}
    </View>
  );
}
