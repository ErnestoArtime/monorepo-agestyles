import { palette, colors } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import { Card, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { router } from "expo-router";
import { useRef, useCallback, useEffect, useState } from "react";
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
  pending_catalogs?: number;
  top_stores: { id: string; name: string; orders: number; revenue: number }[];
  stores_without_sales: number;
};

const PERIODS = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
];
const STORE_STATUS: Record<string, string> = {
  open: "Abiertas",
  pending_approval: "Pendientes",
  terminated: "Cerradas",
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
  new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: code,
    currencyDisplay: "code",
  }).format(value);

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

  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const next = await adminRequest<Overview>(`/admin/agestyles/overview?days=${days}`);
      if (ticket === latest.current) setData(next);
    } catch (cause) {
      if (ticket === latest.current)
        setError(adminError(cause, "No se pudo cargar el resumen del marketplace."));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [adminRequest, days]);

  useEffect(() => {
    void load();
  }, [load]);

  const currencies = data ? Object.keys(data.revenue.current) : [];
  const codes = data ? [...new Set([...currencies, ...Object.keys(data.revenue.previous)])] : [];
  return (
    <OperationList
      title="Resumen"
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
          <View style={styles.hero}>
            <View style={styles.heading}>
              <Icon name="chart" color={colors.dark.action} size={19} />
              <Text style={styles.caption}>Ventas · {data.days} días</Text>
            </View>
            {codes.length ? (
              codes.map((code) => (
                <View key={code} style={styles.revenue}>
                  <Text style={styles.amount}>{money(data.revenue.current[code] ?? 0, code)}</Text>
                  <Text style={styles.caption}>
                    {trend(data.revenue.current[code] ?? 0, data.revenue.previous[code] ?? 0)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.amount}>Sin ventas</Text>
            )}
            <View style={styles.orders}>
              <Icon name="shoppingBag" size={18} color={colors.dark.action} />
              <Text style={styles.orderCount}>
                {data.orders.current} {data.orders.current === 1 ? "pedido" : "pedidos"}
              </Text>
              <Text style={styles.caption}>{trend(data.orders.current, data.orders.previous)}</Text>
            </View>
          </View>
          <View style={styles.grid}>
            <Card style={styles.tile}>
              <View style={styles.heading}>
                <Icon name="creditCard" size={20} color={theme.action} />
                <Text style={styles.value}>{data.pending_payments}</Text>
              </View>
              <Text style={styles.label}>Pagos por verificar</Text>
            </Card>
            <Card
              style={styles.tile}
              onPress={() => router.push("/admin/catalogos")}
              accessibilityLabel={`Catálogos por preparar: ${data.pending_catalogs ?? 0}`}
            >
              <View style={styles.heading}>
                <Icon name="boxes" size={20} color={theme.action} />
                <Text style={styles.value}>{data.pending_catalogs ?? 0}</Text>
              </View>
              <Text style={styles.label}>Catálogos por preparar</Text>
            </Card>
            <Card style={styles.tile}>
              <View style={styles.heading}>
                <Icon name="store" size={20} color={theme.action} />
                <Text style={styles.value}>{data.stores_without_sales}</Text>
              </View>
              <Text style={styles.label}>Tiendas aprobadas sin ventas</Text>
            </Card>
          </View>

          {currencies.length <= 1 ? (
            <Section title="Tiendas que más venden">
              {data.top_stores.length ? (
                data.top_stores.map((store, index) => (
                  <View key={store.id} style={styles.row}>
                    <Text style={styles.rank}>{index + 1}</Text>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{store.name}</Text>
                      <Text style={styles.hint}>
                        {store.orders} {store.orders === 1 ? "pedido" : "pedidos"}
                      </Text>
                    </View>
                    <Text style={styles.rowTitle}>{money(store.revenue, currencies[0])}</Text>
                  </View>
                ))
              ) : (
                <Text style={[styles.hint, styles.pad]}>Aún no hay ventas en este período.</Text>
              )}
            </Section>
          ) : (
            <Text style={[styles.hint, { marginTop: 12 }]}>
              La clasificación por tienda requiere ventas en una sola moneda.
            </Text>
          )}
          <Section title={`Tiendas · ${data.stores.total}`}>
            <View style={styles.badges}>
              {Object.entries(data.stores.by_status).map(([status, count]) => (
                <StatusBadge
                  key={status}
                  label={`${STORE_STATUS[status] ?? "Otras"}: ${count}`}
                  tone={
                    status === "approved" || status === "open"
                      ? "success"
                      : status === "suspended"
                        ? "error"
                        : "warning"
                  }
                />
              ))}
            </View>
          </Section>
          <Section title="Productos">
            <View style={styles.badges}>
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
    hero: {
      backgroundColor: palette.nightBlue,
      borderRadius: 18,
      overflow: "hidden",
      paddingTop: 16,
      paddingHorizontal: 16,
      gap: 10,
      marginBottom: 10,
    },
    heading: { flexDirection: "row", alignItems: "center", gap: 9 },
    caption: { color: colors.dark.action, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    revenue: { gap: 3 },
    amount: { color: palette.white, fontSize: 28, fontWeight: "700", letterSpacing: -0.6 },
    orders: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      columnGap: 9,
      rowGap: 4,
      marginHorizontal: -16,
      paddingHorizontal: 16,
      paddingVertical: 13,
      backgroundColor: palette.nightBlueHover,
    },
    orderCount: { color: palette.white, fontSize: 16, fontWeight: "700" },
    bar: { marginBottom: 12 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    tile: { flexGrow: 1, flexBasis: 128, gap: 6, padding: 12 },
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
    rank: {
      color: theme.action,
      backgroundColor: theme.quietSurface,
      textAlign: "center",
      lineHeight: 30,
      borderRadius: 10,
      width: 30,
      fontWeight: "700",
    },
    flex: { flex: 1, gap: 2 },
    rowTitle: { flexShrink: 1, color: theme.text, fontSize: 15, fontWeight: "600" },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 14 },
  });
