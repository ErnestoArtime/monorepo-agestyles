import { colors, palette } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

type Option<T> = { value: T; label: string };

// Counts always describe the current result set, before applying the selected status.
export function OperationSummary<T extends string>({
  store,
  scope,
  options,
  states,
  apart,
  totals,
  value,
  onChange,
}: {
  store?: string;
  scope: string;
  options: Option<T>[];
  states: readonly (string | undefined)[];
  /** A state with its own filter that «Todos» leaves out. */
  apart?: T;
  /** Counted by the server over everything; without it, over `states` (AG-251). */
  totals?: Record<string, number>;
  value: T;
  onChange: (value: T) => void;
}) {
  const counts = new Map<string, number>(Object.entries(totals ?? {}));
  if (!totals)
    for (const state of states) if (state) counts.set(state, (counts.get(state) ?? 0) + 1);
  const filters = options.filter(
    (option) => option.value === "all" || option.value === value || counts.has(option.value),
  );
  return (
    <View style={styles.panel}>
      <View style={styles.heading}>
        <Icon name="store" size={17} color={colors.dark.action} />
        <Text style={styles.store}>{store || "Tienda"}</Text>
        <Text style={styles.scope}>{scope}</Text>
      </View>
      <View style={styles.filters}>
        {filters.map((option) => {
          const selected = option.value === value;
          const count =
            option.value === "all" && !totals
              ? states.length - (counts.get(apart ?? "") ?? 0)
              : (counts.get(option.value) ?? 0);

          const color = selected ? palette.nightBlue : palette.white;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label + ", " + count}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.filter,
                { flexBasis: filters.length === 3 ? 84 : 120 },
                selected && styles.selected,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.label, { color }]}>{option.label}</Text>
              <Text style={[styles.count, { color }]}>{count}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  panel: {
    borderRadius: 16,
    backgroundColor: palette.nightBlue,
    marginBottom: 14,
    overflow: "hidden",
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 8,
    flexWrap: "wrap",
  },
  store: { color: palette.white, fontSize: 16, fontWeight: "700", flexShrink: 1 },
  scope: { color: colors.dark.action, marginLeft: "auto", fontSize: 13 },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 6,
    gap: 4,
    backgroundColor: palette.nightBlueHover,
  },
  filter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 6,
    minHeight: 44,
    paddingVertical: 6,
    flexGrow: 1,
    maxWidth: "100%",
    borderRadius: 11,
  },
  selected: { backgroundColor: palette.ivory },
  pressed: { opacity: 0.78 },
  count: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  label: { fontSize: 13, fontWeight: "500", flexShrink: 1, textAlign: "center" },
});
