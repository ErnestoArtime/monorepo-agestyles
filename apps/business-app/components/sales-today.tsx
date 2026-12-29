import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money } from "../lib/commissions";
import { Section } from "./operation-list";

type Sold = { amount: number; count: number; collected: number };

/** «Hoy» and «Esta semana» in the summary (AG-252). What is due is in «Pedidos por atender». */
export function SalesToday() {
  const theme = useBusinessTheme();
  const { request, seller } = useBusiness();
  const [data, setData] = useState<{ store?: string; today: Sold; week: Sold } | null>(null);
  const store = seller?.id;
  useFocusEffect(
    useCallback(() => {
      let live = true;
      request<{ today: Sold; week: Sold }>("/vendor/agestyles/sales-summary")
        .then((next) => live && setData({ ...next, store }))
        // The rest of the summary says it when there is no connection.
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [request, store]),
  );
  if (!data || data.store !== store) return null;
  return (
    <Section title="Ventas">
      <View style={styles.row}>
        {(
          [
            ["Hoy", data.today],
            ["Esta semana", data.week],
          ] as const
        ).map(([label, { amount, count, collected }]) => (
          <View key={label} style={styles.figure} accessible>
            <Text style={[styles.detail, { color: theme.muted }]}>{label}</Text>
            <Text style={[styles.amount, { color: theme.text }]}>{money(amount)}</Text>
            <Text style={[styles.detail, { color: theme.muted }]}>
              {count
                ? `${count} ${count === 1 ? "venta" : "ventas"} · ${collected >= amount ? "todo cobrado" : `cobrado ${money(collected)}`}`
                : "Sin ventas"}
            </Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 16, padding: 16 },
  figure: { flexGrow: 1, flexBasis: 140, gap: 4 },
  amount: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  detail: { fontSize: 13, lineHeight: 18 },
});
