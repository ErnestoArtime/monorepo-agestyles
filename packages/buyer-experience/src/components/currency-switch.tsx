import { useUiTheme } from "@agestyles/ui-native";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useCurrency } from "../hooks/use-currency";

/** «USD | CUP»: which currency the prices show first. Hidden until a CUP rate exists. */
export function CurrencySwitch({ compact = false }: { compact?: boolean }) {
  const { color } = useUiTheme();
  const { display, setDisplay, available } = useCurrency();
  if (!available) return null;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Moneda de los precios"
      style={[styles.group, { borderColor: color.border, backgroundColor: color.surface }]}
    >
      {(["usd", "cup"] as const).map((code) => {
        const active = display === code;
        return (
          <Pressable
            key={code}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              code === "usd" ? "Ver precios en dólares" : "Ver precios en pesos cubanos"
            }
            onPress={() => setDisplay(code)}
            style={[
              styles.option,
              compact && styles.compact,
              active && { backgroundColor: color.action },
            ]}
          >
            <Text style={[styles.label, { color: active ? color.onAction : color.muted }]}>
              {code.toUpperCase()}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
    alignSelf: "flex-start",
  },
  option: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    minWidth: 48,
    alignItems: "center",
  },
  compact: { paddingHorizontal: 9, paddingVertical: 4, minWidth: 40 },
  label: { fontSize: 12, fontWeight: "700", letterSpacing: 0.4 },
});
