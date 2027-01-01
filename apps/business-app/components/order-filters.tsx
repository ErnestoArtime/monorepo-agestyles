import { Button, PillGroup, SearchField } from "@agestyles/ui-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useResponsive } from "../hooks/use-responsive";
import { OperationSummary } from "./operation-summary";

export type OrderFilters = {
  q: string;
  days: "all" | "1" | "7" | "30";
  stage: "all" | "to_prepare" | "to_deliver" | "delivered" | "canceled";
  payment: "all" | "to_collect" | "review" | "paid";
};
export const NO_FILTERS: OrderFilters = { q: "", days: "all", stage: "all", payment: "all" };
export type OrderCounts = { stages: Record<string, number>; payments: Record<string, number> };

const civil = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "America/Havana" });

/** The same for the list and for its CSV. The days are those of Havana, today included. */
export function filtersQuery({ q, days, stage, payment }: OrderFilters, now = new Date()) {
  const from = new Date(now.getTime() - (Number(days) - 1) * 24 * 60 * 60 * 1000);
  return new URLSearchParams({
    ...(q ? { q } : {}),
    ...(days === "all" ? {} : { from: civil(from) }),
    ...(stage === "all" ? {} : { stage }),
    ...(payment === "all" ? {} : { payment }),
  }).toString();
}

const STAGES: { value: OrderFilters["stage"]; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "to_prepare", label: "Por preparar" },
  { value: "to_deliver", label: "Por entregar" },
  { value: "delivered", label: "Entregados" },
  { value: "canceled", label: "Cancelados" },
];

const sum = (counts: Record<string, number>, ...keys: string[]) =>
  keys.reduce((total, key) => total + (counts[key] ?? 0), 0);

/** Search, dates, payment and stage of the store's orders, counted by the server (AG-251). */
export function OrderFilterBar({
  store,
  text,
  onText,
  filters,
  counts,
  onChange,
  onExport,
  exporting,
  action,
  placeholder = "Número, nombre, teléfono o artículo",
}: {
  store?: string;
  text: string;
  onText: (text: string) => void;
  filters: OrderFilters;
  counts: OrderCounts;
  onChange: (change: Partial<OrderFilters>) => void;
  /** Only for who runs the store: the file has names and phones. */
  onExport?: () => void;
  exporting: boolean;
  /** The main button of the page, which stays whatever is filtered (AG-304). */
  action?: ReactNode;
  placeholder?: string;
}) {
  const { stages, payments } = counts;
  const { isWideWeb } = useResponsive();
  const totals: Record<string, number> = Object.fromEntries(
    Object.entries({
      all: Object.values(stages).reduce((total, count) => total + count, 0),
      to_prepare: sum(stages, "pending", "preparing"),
      to_deliver: sum(stages, "ready", "dispatched", "partial"),
      delivered: sum(stages, "delivered"),
      canceled: sum(stages, "canceled"),
    }).filter(([, count]) => count > 0),
  );
  const withCount = (label: string, ...keys: string[]) => {
    const count = sum(payments, ...keys);
    return count ? `${label} · ${count}` : label;
  };
  const search = <SearchField value={text} onChangeText={onText} placeholder={placeholder} />;
  const payment = (
    <PillGroup
      accessibilityLabel="Estado del pago"
      value={filters.payment}
      onChange={(payment) => onChange({ payment })}
      options={[
        { value: "all", label: "Cualquier pago" },
        { value: "to_collect", label: withCount("Por cobrar", "due", "review", "rejected") },
        { value: "review", label: withCount("Comprobante por revisar", "review") },
        { value: "paid", label: withCount("Cobrados", "paid") },
      ]}
    />
  );
  const days = (
    <PillGroup
      accessibilityLabel="Fecha del pedido"
      value={filters.days}
      onChange={(days) => onChange({ days })}
      options={[
        { value: "all", label: "Siempre" },
        { value: "1", label: "Hoy" },
        { value: "7", label: "7 días" },
        { value: "30", label: "30 días" },
      ]}
    />
  );
  const exportButton = (title: string) =>
    onExport ? (
      <Button
        icon="arrowDown"
        variant="secondary"
        title={exporting ? "Exportando…" : title}
        accessibilityLabel="Exportar estos pedidos (CSV)"
        disabled={exporting}
        onPress={onExport}
        style={styles.export}
      />
    ) : null;
  // Three rows, so the first orders are seen without scrolling (AG-304).
  if (isWideWeb)
    return (
      <View style={styles.tools}>
        <View style={styles.row}>
          <View style={styles.search}>{search}</View>
          {exportButton("Exportar (CSV)")}
          {action}
        </View>
        <PillGroup
          accessibilityLabel="Etapa de entrega"
          value={filters.stage}
          onChange={(stage) => onChange({ stage })}
          options={STAGES.map(({ value, label }) => ({
            value,
            label: totals[value] ? `${label} · ${totals[value]}` : label,
          }))}
        />
        <View style={[styles.row, styles.apart]}>
          {payment}
          {days}
        </View>
      </View>
    );
  return (
    <View style={styles.tools}>
      {action}
      {search}
      <OperationSummary
        store={store}
        scope="Etapa de entrega"
        states={[]}
        totals={totals}
        options={STAGES}
        value={filters.stage}
        onChange={(stage) => onChange({ stage })}
      />
      {payment}
      {days}
      {exportButton("Exportar estos pedidos (CSV)")}
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { gap: 10, marginBottom: 14 },
  export: { alignSelf: "flex-start" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  apart: { justifyContent: "space-between" },
  search: { flexGrow: 1, flexBasis: 260 },
});
