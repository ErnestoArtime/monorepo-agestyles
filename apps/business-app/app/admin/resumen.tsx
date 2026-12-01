import { Card, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { adminError } from "../../lib/admin";

type Overview = {
  days: number;
  orders: { current: number; previous: number };
  revenue: { current: Record<string, number>; previous: Record<string, number> };
  stores: { total: number; by_status: Record<string, number> };
  products: Record<string, number>;
  pending_payments: number;
  top_stores: { id: string; name: string; orders: number; revenue: number }[];
  stores_without_sales: number;
};

const PERIODS = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
];
const STORE_STATUS: Record<string, string> = {
  approved: "Aprobadas",
  pending: "Pendientes",
  suspended: "Suspendidas",
  rejected: "Rechazadas",
};
const PRODUCT_STATUS: Record<string, string> = {
  published: "Publicados",
  proposed: "En revisión",
  draft: "Borradores",
  rejected: "Rechazados",
};

const money = (value: number, code = "USD") =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: code }).format(value);

function trend(current: number, previous: number) {
  if (!previous) return current ? "Nuevo" : "Sin cambios";
  const change = Math.round(((current - previous) / previous) * 100);
  return `${change > 0 ? "+" : ""}${change} % frente al período anterior`;
}

/** Administración → «Resumen»: la actividad de todo el marketplace de un vistazo. */
export default function OverviewScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [days, setDays] = useState("30");
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await adminRequest<Overview>(`/admin/agestyles/overview?days=${days}`));
    } catch (cause) {
      setError(adminError(cause, "No se pudo cargar el resumen del marketplace."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest, days]);

  useEffect(() => {
    void load();
  }, [load]);

  const revenue = data ? Object.entries(data.revenue.current) : [];
  return (
    <OperationList
      title="Resumen del marketplace"
      subtitle="Ventas, pedidos y tiendas de toda la plataforma."
      loading={loading && !data}
      skeleton="stats"
      error={error}
      onRefresh={() => void load()}
    >
      <View style={styles.bar}>
        <PillGroup accessibilityLabel="Período" value={days} onChange={setDays} options={PERIODS} />
      </View>
      {data ? (
        <>
          <View style={styles.grid}>
            <Card style={styles.tile}>
              <Text style={styles.value}>{data.orders.current}</Text>
              <Text style={styles.label}>Pedidos</Text>
              <Text style={styles.hint}>{trend(data.orders.current, data.orders.previous)}</Text>
            </Card>
            <Card style={styles.tile}>
              <Text style={styles.value}>
                {revenue.length ? revenue.map(([code, v]) => money(v, code)).join(" · ") : money(0)}
              </Text>
              <Text style={styles.label}>Ventas</Text>
              <Text style={styles.hint}>
                {trend(
                  Object.values(data.revenue.current).reduce((a, b) => a + b, 0),
                  Object.values(data.revenue.previous).reduce((a, b) => a + b, 0),
                )}
              </Text>
            </Card>
            <Card style={styles.tile}>
              <Text style={styles.value}>{data.pending_payments}</Text>
              <Text style={styles.label}>Pagos por verificar</Text>
            </Card>
            <Card style={styles.tile}>
              <Text style={styles.value}>{data.stores_without_sales}</Text>
              <Text style={styles.label}>Tiendas aprobadas sin ventas</Text>
            </Card>
          </View>

          <Section title="Tiendas que más venden">
            {data.top_stores.length ? (
              data.top_stores.map((store, index) => (
                <View key={store.id} style={styles.row}>
                  <Text style={styles.rank}>{index + 1}</Text>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{store.name}</Text>
                    <Text style={styles.hint}>{store.orders} pedidos</Text>
                  </View>
                  <Text style={styles.rowTitle}>{money(store.revenue)}</Text>
                </View>
              ))
            ) : (
              <Text style={[styles.hint, styles.pad]}>Aún no hay ventas en este período.</Text>
            )}
          </Section>

          <Section title="Tiendas y productos">
            <View style={styles.badges}>
              {Object.entries(data.stores.by_status).map(([status, count]) => (
                <StatusBadge
                  key={status}
                  label={`${STORE_STATUS[status] ?? "Otras"}: ${count}`}
                  tone={
                    status === "approved" ? "success" : status === "suspended" ? "error" : "warning"
                  }
                />
              ))}
              {Object.entries(data.products).map(([status, count]) => (
                <StatusBadge
                  key={status}
                  label={`${PRODUCT_STATUS[status] ?? "Otros"}: ${count}`}
                  tone={status === "published" ? "success" : "neutral"}
                />
              ))}
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    bar: { marginBottom: 12 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 12 },
    tile: { flexGrow: 1, flexBasis: 160, gap: 4, padding: 14 },
    value: { color: theme.text, fontSize: 24, fontWeight: "700" },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    pad: { padding: 14 },
    row: {
      minHeight: 56,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    rank: { color: theme.muted, fontSize: 15, fontWeight: "700", width: 20 },
    flex: { flex: 1, gap: 2 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 14 },
  });
