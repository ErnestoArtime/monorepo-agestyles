import { useUiTheme } from "@agestyles/ui-native";
import { StyleSheet, Text, View } from "react-native";

// The caller owns currency, rounding and the optional CUP reference.
export function PurchaseTotal({ value }: { value: string }) {
  const { color } = useUiTheme();
  return (
    <View style={[styles.row, { backgroundColor: color.quietSurface }]}>
      <Text style={[styles.label, { color: color.text }]}>Total</Text>
      <Text style={[styles.amount, { color: color.text }]}>{value}</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 6,
  },
  label: { fontSize: 15, fontWeight: "600" },
  amount: {
    fontSize: 19,
    letterSpacing: -0.35,
    fontWeight: "700",
    marginLeft: "auto",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
    flexShrink: 1,
  },
});
