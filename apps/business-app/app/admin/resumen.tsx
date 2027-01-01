import { Publisher } from "../../components/publisher";
import { palette, colors } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import { AnimatedNumber, Button, Card, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { router } from "expo-router";
import { useRef, useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DateRangePicker, NO_RANGE, type DateRange } from "../../components/date-range";
import { OperationList, Row, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useResponsive } from "../../hooks/use-responsive";
import { money, serverMessage, shortDate } from "../../lib/admin";
import { downloadAdminCsv } from "../../lib/admin-csv";
import { overviewBars, type OverviewDay, type OverviewMetric } from "../../lib/admin-overview";
import { pendingRows, type Pending } from "../../lib/admin-pending";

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
  without_sales: { id: string; name: string }[];
  from: string;
  to: string;
  collected: { current: Record<string, number>; previous: Record<string, number> };
  new_stores: { current: number; previous: number };
  new_buyers: { current: number; previous: number };
  series: OverviewDay[];
};

const PERIODS = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
  { value: "dates", label: "Elegir fechas" },
];
const METRICS: { value: OverviewMetric; label: string }[] = [
  { value: "ordered", label: "Importe pedido" },
  { value: "collected", label: "Cobrado" },
  { value: "orders", label: "Número de pedidos" },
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

function trend(current: number, previous: number) {
  if (!previous) return current ? "Nada en el período anterior" : "Igual que el período anterior";
  const change = Math.round(((current - previous) / previous) * 100);
  return `${change > 0 ? "+" : ""}${change} % frente al período anterior`;
}

/** Administración → «Resumen»: la actividad de todo el marketplace de un vistazo. */
export default function OverviewScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { adminRequest, adminFile } = useAdmin();
  const [days, setDays] = useState("30");
  const [range, setRange] = useState<DateRange>(NO_RANGE);
  const [metric, setMetric] = useState<OverviewMetric>("ordered");
  const [pending, setPending] = useState<Pending | null>(null);
  const [exporting, setExporting] = useState(false);
  const [idle, setIdle] = useState(false);
  const period =
    days === "dates" && range.from
      ? `from=${range.from}${range.to ? `&to=${range.to}` : ""}`
      : `days=${days === "dates" ? "30" : days}`;
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const [next, waiting] = await Promise.all([
        adminRequest<Overview>(`/admin/agestyles/overview?${period}`),
        // Its own answer: the figures are still useful when this one fails.
        adminRequest<{ pending: Pending }>("/admin/agestyles/pending").catch(() => null),
      ]);
      if (ticket !== latest.current) return;
      setData(next);
      setPending(waiting?.pending ?? null);
    } catch (cause) {
      if (ticket === latest.current)
        setError(serverMessage(cause, "No se pudo cargar el resumen del marketplace."));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [adminRequest, period]);

  useEffect(() => {
    void load();
  }, [load]);

  async function exportCsv() {
    if (!data) return;
    setExporting(true);
    setError("");
    try {
      await downloadAdminCsv(
        await adminFile(`/admin/agestyles/orders/export?from=${data.from}&to=${data.to}`),
        `pedidos-${data.from}-${data.to}.csv`,
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron exportar los pedidos."));
    } finally {
      setExporting(false);
    }
  }

  const rows = pending ? pendingRows(pending) : [];
  const currencies = data ? Object.keys(data.revenue.current) : [];
  const codes = data
    ? [
        ...new Set([
          ...currencies,
          ...Object.keys(data.revenue.previous),
          ...Object.keys(data.collected.current),
        ]),
      ]
    : [];
  const chart = data ? overviewBars(data.series, metric, codes[0] ?? "USD") : null;
  const amount = (value: number) =>
    metric === "orders" ? String(value) : money(value, codes[0] ?? "USD");
  return (
    <OperationList
      title="Resumen"
      subtitle="Lo pendiente, los pedidos, los cobros y las tiendas de toda la plataforma."
      loading={loading && !data}
      skeleton="stats"
      error={error}
      onRefresh={() => void load()}
    >
      <Publisher />
      {pending ? (
        <Section title="Pendiente" first>
          {rows.map(({ queue, label, icon, href, count }) => (
            <Row
              key={queue}
              icon={icon}
              title={label}
              trailing={count === null ? "Sin contar" : String(count)}
              action={() => router.push(href as never)}
            />
          ))}
          {rows.length ? null : <Row icon="check" title="No hay nada esperando" />}
        </Section>
      ) : null}
      <View style={styles.bar}>
        <PillGroup accessibilityLabel="Período" value={days} onChange={setDays} options={PERIODS} />
        {days === "dates" ? <DateRangePicker value={range} onChange={setRange} /> : null}
      </View>
      {data ? (
        <>
          <View style={styles.hero}>
            <View style={styles.heading}>
              <Icon name="chart" color={colors.dark.action} size={19} />
              <Text style={styles.caption}>
                Del {shortDate(data.from + "T12:00:00")} al {shortDate(data.to + "T12:00:00")}
              </Text>
            </View>
            {codes.length ? (
              codes.map((code) => (
                <View key={code} style={styles.revenue}>
                  <Text style={styles.caption}>Importe pedido</Text>
                  <AnimatedNumber
                    value={data.revenue.current[code] ?? 0}
                    format={(value) => money(value, code)}
                    enabled={!error && typeof data.revenue.current[code] === "number"}
                    style={styles.amount}
                  />
                  <Text style={styles.caption}>
                    {trend(data.revenue.current[code] ?? 0, data.revenue.previous[code] ?? 0)}
                  </Text>
                  <Text style={[styles.caption, styles.second]}>Cobrado</Text>
                  <AnimatedNumber
                    value={data.collected.current[code] ?? 0}
                    format={(value) => money(value, code)}
                    enabled={!error && typeof data.collected.current[code] === "number"}
                    style={styles.collected}
                  />
                  <Text style={styles.caption}>
                    {trend(data.collected.current[code] ?? 0, data.collected.previous[code] ?? 0)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.amount}>Sin pedidos</Text>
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
            {(
              [
                ["store", "Tiendas nuevas", data.new_stores],
                ["users", "Compradores nuevos", data.new_buyers],
              ] as const
            ).map(([icon, label, { current, previous }]) => (
              <Card key={label} style={styles.tile}>
                <View style={styles.heading}>
                  <Icon name={icon} size={20} color={theme.action} />
                  <Text style={styles.value}>{current}</Text>
                </View>
                <Text style={styles.label}>{label}</Text>
                <Text style={styles.hint}>{previous} en el período anterior</Text>
              </Card>
            ))}
            <Card
              style={styles.tile}
              onPress={() => setIdle(!idle)}
              accessibilityLabel={`Tiendas abiertas sin pedidos: ${data.stores_without_sales}. ${idle ? "Ocultar" : "Ver"} cuáles`}
            >
              <View style={styles.heading}>
                <Icon name="history" size={20} color={theme.action} />
                <Text style={styles.value}>{data.stores_without_sales}</Text>
              </View>
              <Text style={styles.label}>Tiendas abiertas sin pedidos</Text>
              <Text style={styles.hint}>{idle ? "Ocultar" : "Ver cuáles"}</Text>
            </Card>
          </View>

          {idle ? (
            <Section title={`Abiertas sin pedidos en el período (${data.stores_without_sales})`}>
              {data.without_sales.map((store) => (
                <Row
                  key={store.id}
                  title={store.name}
                  action={() => router.push(`/admin/productos?tienda=${store.id}`)}
                />
              ))}
              {data.without_sales.length ? null : <Row title="Todas han recibido pedidos" />}
            </Section>
          ) : null}
          {chart ? (
            <Section title="Evolución">
              <View style={[styles.pad, styles.evolution]}>
                <PillGroup
                  accessibilityLabel="Qué se muestra"
                  value={metric}
                  onChange={setMetric}
                  options={METRICS}
                />
                {chart.top > 0 ? (
                  <>
                    <Text style={styles.hint}>
                      Máximo: {amount(chart.top)}
                      {chart.days > 1 ? ` en ${chart.days} días` : " en un día"}
                      {metric !== "orders" && codes.length > 1 ? ` · solo ${codes[0]}` : ""}
                    </Text>
                    <View
                      accessible
                      accessibilityRole="image"
                      accessibilityLabel={`Evolución: ${chart.bars
                        .filter(({ value }) => value > 0)
                        .map(
                          ({ from, value }) => `${shortDate(from + "T12:00:00")}, ${amount(value)}`,
                        )
                        .join("; ")}`}
                      style={styles.chart}
                    >
                      {chart.bars.map(({ from, value }) => (
                        <View
                          key={from}
                          style={[
                            styles.chartBar,
                            {
                              height: `${value ? Math.max(3, (value / chart.top) * 100) : 1}%`,
                              backgroundColor: value ? theme.action : theme.border,
                            },
                          ]}
                        />
                      ))}
                    </View>
                    <View style={styles.axis}>
                      <Text style={styles.hint}>{shortDate(data.from + "T12:00:00")}</Text>
                      <Text style={styles.hint}>{shortDate(data.to + "T12:00:00")}</Text>
                    </View>
                  </>
                ) : (
                  <Text style={styles.hint}>Nada en este período.</Text>
                )}
                <Button
                  title={exporting ? "Exportando…" : "Exportar los pedidos del período (CSV)"}
                  icon="arrowDown"
                  variant="secondary"
                  disabled={exporting}
                  style={isWideWeb && styles.start}
                  onPress={() => void exportCsv()}
                />
              </View>
            </Section>
          ) : null}

          {currencies.length <= 1 ? (
            <Section title="Tiendas con más pedidos por importe">
              {data.top_stores.length ? (
                data.top_stores.map((store, index) => (
                  <Pressable
                    key={store.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${store.name}: ver la tienda`}
                    onPress={() => router.push(`/admin/tiendas?tienda=${store.id}`)}
                    style={({ pressed }) => [
                      styles.row,
                      pressed && { backgroundColor: theme.quietSurface },
                    ]}
                  >
                    <Text style={styles.rank}>{index + 1}</Text>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{store.name}</Text>
                      <Text style={styles.hint}>
                        {store.orders} {store.orders === 1 ? "pedido" : "pedidos"}
                      </Text>
                    </View>
                    <AnimatedNumber
                      key={currencies[0] ?? "USD"}
                      value={store.revenue}
                      format={(value) => money(value, currencies[0])}
                      enabled={!error && currencies.length === 1}
                      style={styles.rowTitle}
                    />
                    <Icon name="chevronRight" size={20} color={theme.muted} />
                  </Pressable>
                ))
              ) : (
                <Text style={[styles.hint, styles.pad]}>Aún no hay pedidos en este período.</Text>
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
    second: { marginTop: 8 },
    collected: { color: palette.white, fontSize: 22, fontWeight: "700" },
    evolution: { gap: 10 },
    start: { alignSelf: "flex-start" },
    chart: { height: 120, flexDirection: "row", alignItems: "flex-end", gap: 2 },
    chartBar: { flex: 1, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
    axis: { flexDirection: "row", justifyContent: "space-between" },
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
    bar: { marginTop: 14, marginBottom: 12, gap: 10 },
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
