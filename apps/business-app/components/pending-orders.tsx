import { Icon, type IconName } from "@agestyles/icons";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money } from "../lib/admin";
import { Section } from "./operation-list";

/** What `/vendor/agestyles/orders/summary` answers. */
export type PendingOrders = {
  orders: number;
  to_prepare: number;
  to_deliver: number;
  to_collect: number;
  delivered_unpaid: number;
  to_review: number;
  amount: number;
  currency_code: string;
};

/** Whether the store has any order waiting for it. */
export const hasPendingOrders = (summary: PendingOrders | null) =>
  Boolean(summary && (summary.to_prepare || summary.to_deliver || summary.to_collect));

/** «Por preparar», «Por entregar» and «Por cobrar»; each one opens its orders (AG-251). */
export function PendingOrdersSection({ summary }: { summary: PendingOrders | null }) {
  const router = useRouter();
  const theme = useBusinessTheme();
  if (!summary || !hasPendingOrders(summary)) return null;
  const { delivered_unpaid: unpaid, to_review: review } = summary;
  const rows: { filter: string; icon: IconName; count: number; title: string; detail: string }[] = [
    {
      filter: "to_prepare",
      icon: "package",
      count: summary.to_prepare,
      title: "Por preparar",
      detail: "Pedidos sin preparar o a medias",
    },
    {
      filter: "to_deliver",
      icon: "truck",
      count: summary.to_deliver,
      title: "Por entregar",
      detail: "Preparados o de camino",
    },
    {
      filter: "to_collect",
      icon: "wallet",
      count: summary.to_collect,
      title: "Por cobrar",
      detail: [
        money(summary.amount, summary.currency_code),
        unpaid ? `${unpaid} ya ${unpaid === 1 ? "entregado" : "entregados"}` : "",
        review ? `${review} con comprobante por revisar` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    },
  ];
  return (
    <Section title="Pedidos por atender">
      {rows
        .filter(({ count }) => count > 0)
        .map(({ filter, icon, count, title, detail }, index) => (
          <Pressable
            key={filter}
            accessibilityRole="button"
            accessibilityLabel={`${title}: ${count}. ${detail}`}
            onPress={() =>
              router.push({ pathname: "/(tabs)/orders", params: { filtro: filter } } as never)
            }
            style={({ pressed }) => [
              styles.row,
              index > 0 && {
                borderTopColor: theme.border,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
              pressed && { backgroundColor: theme.quietSurface },
            ]}
          >
            <Icon name={icon} size={20} color={theme.action} />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
              <Text style={[styles.detail, { color: theme.muted }]}>{detail}</Text>
            </View>
            <Text style={[styles.count, { color: theme.text }]}>{count}</Text>
            <Icon name="chevronRight" size={18} color={theme.muted} />
          </Pressable>
        ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  copy: { flex: 1, gap: 3 },
  title: { fontSize: 15, fontWeight: "600" },
  detail: { fontSize: 13, lineHeight: 18 },
  count: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
