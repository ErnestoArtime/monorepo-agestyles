import { Button, SearchField } from "@agestyles/ui-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import type { OrderCounts, OrderFilters } from "./order-filters";

/**
 * The filters of the marketplace's orders in a wide browser: two lines instead of a page of pills,
 * so the orders are seen without scrolling (AG-304). Phones keep `OrderFilterBar`.
 */
export function AdminOrderBar({
  text,
  onText,
  filters,
  counts,
  onChange,
  exactDates,
  onExactDates,
  onExport,
  exporting,
  children,
}: {
  text: string;
  onText: (text: string) => void;
  filters: OrderFilters;
  counts: OrderCounts;
  onChange: (change: Partial<OrderFilters>) => void;
  exactDates: boolean;
  onExactDates: (on: boolean) => void;
  onExport: () => void;
  exporting: boolean;
  /** The choice of store. */
  children: ReactNode;
}) {
  const { stages, payments } = counts;
  const counted = (label: string, from: Record<string, number>, ...keys: string[]) => {
    const count = keys.reduce((total, key) => total + (from[key] ?? 0), 0);
    return count ? `${label} (${count})` : label;
  };
  return (
    <View style={styles.bar}>
      <View style={styles.line}>
        <View style={styles.search}>
          <SearchField
            value={text}
            onChangeText={onText}
            placeholder="Número, comprador, tienda, artículo o referencia"
          />
        </View>
        {children}
      </View>
      <View style={styles.line}>
        <Choice
          label="Etapa de entrega"
          value={filters.stage}
          onChange={(stage) => onChange({ stage })}
          options={[
            ["all", "Cualquier etapa"],
            ["to_prepare", counted("Por preparar", stages, "pending", "preparing")],
            ["to_deliver", counted("Por entregar", stages, "ready", "dispatched", "partial")],
            ["delivered", counted("Entregados", stages, "delivered")],
            ["canceled", counted("Cancelados", stages, "canceled")],
          ]}
        />
        <Choice
          label="Estado del pago"
          value={filters.payment}
          onChange={(payment) => onChange({ payment })}
          options={[
            ["all", "Cualquier pago"],
            ["to_collect", counted("Por cobrar", payments, "due", "review", "rejected")],
            ["review", counted("Comprobante por revisar", payments, "review")],
            ["paid", counted("Cobrados", payments, "paid")],
          ]}
        />
        <Choice<OrderFilters["days"] | "exact">
          label="Fecha del pedido"
          value={exactDates ? "exact" : filters.days}
          onChange={(days) => {
            onExactDates(days === "exact");
            onChange({ days: days === "exact" ? "all" : days });
          }}
          options={[
            ["all", "Cualquier fecha"],
            ["1", "Hoy"],
            ["7", "Últimos 7 días"],
            ["30", "Últimos 30 días"],
            ["exact", "Elegir fechas…"],
          ]}
        />
        <View style={styles.export}>
          <Button
            icon="arrowDown"
            variant="secondary"
            title={exporting ? "Exportando…" : "Exportar (CSV)"}
            accessibilityLabel="Exportar estos pedidos (CSV)"
            disabled={exporting}
            onPress={onExport}
          />
        </View>
      </View>
    </View>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const theme = useBusinessTheme();
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      style={{
        height: 48,
        minWidth: 0,
        padding: "0 10px",
        borderRadius: 12,
        border: `1px solid ${value === options[0][0] ? theme.border : theme.action}`,
        background: theme.surface,
        color: theme.text,
        font: "inherit",
        fontFamily: "system-ui, sans-serif",
        fontSize: 15,
        cursor: "pointer",
      }}
    >
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );
}

const styles = StyleSheet.create({
  bar: { gap: 10 },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  search: { flexGrow: 1, flexBasis: 300 },
  export: { marginLeft: "auto" },
});
