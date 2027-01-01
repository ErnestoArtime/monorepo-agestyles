import { colors, palette } from "@agestyles/design-tokens";
import { Icon } from "@agestyles/icons";
import { mediaVariant } from "@agestyles/api-client/media";
import { PillGroup } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useWindowDimensions,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { hasPermission } from "../lib/permissions";
import { CardGrid } from "../components/card-grid";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money } from "../lib/admin";
import { STORE_WEB_URL } from "../lib/commissions";
import { periodDays } from "../lib/periods";

type Totals = {
  amount: number;
  online_amount: number;
  in_store_amount: number;
  count: number;
  units: number;
  average_ticket: number;
  /** Both add up to `amount`; collected is only what is confirmed (AG-252). */
  collected: { amount: number; count: number };
  due: { amount: number; count: number };
};
type ProductRow = {
  product_id: string;
  title: string;
  thumbnail: string | null;
  /** It was sold or seen here, but the store no longer has it (AG-304). */
  gone?: boolean;
};
type TrafficProductRow = ProductRow & {
  views: number;
  clicks: number;
  ctr: number | null;
  add_to_cart: number;
  orders: number;
  units: number;
};
type Analytics = {
  from: string;
  to: string;
  sales: Totals & {
    previous: Totals;
    change: { amount: number | null; count: number | null };
    daily: { date: string; amount: number; count: number }[];
  };
  top_products: (ProductRow & { units: number; amount: number })[];
  stale_products: (ProductRow & { available: number; days_without_sales: number | null })[];
  running_out: (ProductRow & {
    available: number;
    daily_sales: number;
    days_left: number | null;
  })[];
  pending_orders: {
    unprepared: number;
    preparing: number;
    ready: number;
    shipped: number;
    manual_payments: number;
    oldest: { id: string; display_id: number | null; stage: string; hours: number }[];
  };
  traffic: {
    store_views: number;
    product_views: number;
    product_clicks: number;
    add_to_cart_clicks: number;
    ctr: number | null;
    daily: { date: string; views: number; clicks: number }[];
    top_products: TrafficProductRow[];
  };
  agents:
    { agent_id: string; name: string; count: number; amount: number; commission: number }[] | null;
  thresholds: { stale_days: number; cover_days: number };
  /** AG-78: online sales in CUP; `paid` is the part of `agreed` already collected (AG-252). */
  cup?: {
    rate: number | null;
    agreed: { count: number; usd: number; cup: number };
    paid: { count: number; usd: number; cup: number };
    equivalent: { count: number; usd: number; cup: number | null };
  };
};

const pesos = (value: number) =>
  `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(value)} CUP`;

type Period = "1" | "7" | "30" | "90" | "month";
const PERIODS: { value: Period; label: string }[] = [
  { value: "1", label: "Hoy" },
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
  { value: "month", label: "Este mes" },
];
const STAGE: Record<string, string> = {
  unprepared: "Sin preparar",
  preparing: "En preparación",
  ready: "Listo",
  shipped: "Despachado",
};

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
const units = (count: number) => counted(count, "unidad", "unidades");
const views = (count: number) => counted(count, "vista", "vistas");

const age = (hours: number) =>
  hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} ${hours < 48 ? "día" : "días"}`;

/**
 * «Análisis» (AG-39, vistas y clics en AG-59 Fase 6): how the store is doing in a period,
 * compared with the previous one, and what needs attention (stock running out, products that
 * do not sell, open orders). Gestores y comisiones only for the owner and the store's
 * administration (server rule). Traffic is the store's own anonymous views and clicks: the
 * server only ever returns the selected store's events, never another store's.
 */
export default function AnalyticsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const { request, seller, member } = useBusiness();
  const canEditProducts = hasPermission(member, "products", "edit");
  const [panelWidth, setPanelWidth] = useState(0);
  const [period, setPeriod] = useState<Period>("30");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<Analytics>(`/vendor/agestyles/analytics?${periodDays(period)}`));
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      setError(
        status === 403
          ? "Tu rol en esta tienda no permite ver el análisis."
          : "No se pudo cargar el análisis. Inténtalo de nuevo.",
      );
    } finally {
      setLoading(false);
    }
    // The selected store changes what the server returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, period, seller?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxViews = useMemo(
    () => Math.max(1, ...(data?.traffic.daily ?? []).map((day) => day.views)),
    [data],
  );
  const pendingTotal = data
    ? data.pending_orders.unprepared +
      data.pending_orders.preparing +
      data.pending_orders.ready +
      data.pending_orders.shipped
    : 0;

  return (
    <OperationList
      skeleton="stats"
      backLabel="Más"
      title="Análisis"
      subtitle="Ventas, vistas y clics de tu tienda en el período elegido."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
    >
      <View style={styles.toolbar}>
        <PillGroup
          accessibilityLabel="Período"
          value={period}
          onChange={setPeriod}
          options={PERIODS}
        />
      </View>
      {data ? (
        <>
          <View style={styles.summary} onLayout={(e) => setPanelWidth(e.nativeEvent.layout.width)}>
            <View
              style={[
                styles.hero,
                panelWidth > 700 * fontScale && { flexDirection: "row", alignItems: "center" },
              ]}
            >
              <View style={[styles.sales, panelWidth > 700 * fontScale && { width: "44%" }]}>
                <Text style={styles.salesLabel}>Ventas totales</Text>
                <Text style={styles.salesAmount}>{money(data.sales.amount)}</Text>
                <Text style={styles.salesLabel}>
                  {data.sales.change.amount === null
                    ? "Sin datos del período anterior"
                    : `${data.sales.change.amount >= 0 ? "↑" : "↓"} ${Math.abs(data.sales.change.amount).toLocaleString("es-ES")} % frente al período anterior`}
                </Text>
                <View style={styles.channels}>
                  {[
                    ["Cobrado", data.sales.collected.amount],
                    ["Por cobrar", data.sales.due.amount],
                    ["En línea", data.sales.online_amount],
                    ["En tienda", data.sales.in_store_amount],
                  ].map(([name, amount]) => (
                    <View key={name} style={styles.channel}>
                      <Text style={styles.salesLabel}>{name}</Text>
                      <Text style={styles.channelValue}>{money(Number(amount))}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <DailySales key={seller?.id + data.from + data.to} days={data.sales.daily} />
            </View>
            <View style={styles.figures}>
              <Kpi
                compact
                label="Pedidos"
                value={String(data.sales.count)}
                change={data.sales.change.count}
              />
              <Kpi
                compact
                basis={112}
                label="Ticket medio"
                value={money(data.sales.average_ticket)}
              />
              <Kpi compact label="Unidades" value={String(data.sales.units)} />
            </View>
          </View>
          {data.cup && (data.cup.agreed.count > 0 || data.cup.rate) ? (
            <Section plain title="En pesos cubanos (CUP)">
              <CardGrid minColumnWidth={Math.max(158, 158 * fontScale)} maxColumns={3}>
                <Kpi
                  label="Acordado en CUP"
                  value={pesos(data.cup.agreed.cup)}
                  detail={`${data.cup.agreed.count} ${data.cup.agreed.count === 1 ? "pedido" : "pedidos"} · con la tasa fijada en cada uno (${money(data.cup.agreed.usd)})`}
                />
                <Kpi
                  label="De eso, cobrado"
                  value={pesos(data.cup.paid.cup)}
                  detail={`${data.cup.paid.count} ${data.cup.paid.count === 1 ? "pedido" : "pedidos"} con el cobro confirmado (${money(data.cup.paid.usd)})`}
                />
                {data.cup.equivalent.cup !== null ? (
                  <Kpi
                    label="Resto, equivalente"
                    value={pesos(data.cup.equivalent.cup)}
                    detail={`${data.cup.equivalent.count} ${data.cup.equivalent.count === 1 ? "pedido" : "pedidos"} (${money(data.cup.equivalent.usd)}) a ${data.cup.rate} CUP por USD hoy`}
                  />
                ) : null}
              </CardGrid>
              <Text style={styles.cupNote}>
                Solo pedidos en línea, con el envío incluido. Las comisiones y los planes siguen en
                USD.
              </Text>
            </Section>
          ) : null}

          <View style={{ marginTop: 24, marginBottom: 12 }}>
            <Text
              accessibilityRole="header"
              style={{ fontWeight: "600", color: theme.text, fontSize: 18 }}
            >
              Tráfico de la tienda
            </Text>
          </View>
          <CardGrid minColumnWidth={Math.max(158, 158 * fontScale)} maxColumns={4}>
            <Kpi label="Vistas de la tienda" value={String(data.traffic.store_views)} />
            <Kpi label="Vistas de productos" value={String(data.traffic.product_views)} />
            <Kpi label="Clics en productos" value={String(data.traffic.product_clicks)} />
            <Kpi
              label="CTR (clics / vistas)"
              value={
                data.traffic.ctr === null ? "—" : `${data.traffic.ctr.toLocaleString("es-ES")} %`
              }
              detail={`${counted(data.traffic.add_to_cart_clicks, "clic", "clics")} en «Agregar al carrito»`}
            />
          </CardGrid>

          <Section title="Vistas por día">
            <Text style={[styles.pad, styles.muted]}>
              Vistas de la tienda y de sus productos, en la vitrina y en Tienda. Las vistas se
              cuentan desde que se publicó esta versión; los días anteriores muestran cero.
            </Text>
            {data.traffic.daily.some((day) => day.views !== 0) ? (
              <>
                <View style={styles.chart} accessibilityLabel="Gráfico de vistas por día">
                  {data.traffic.daily.map((day) => (
                    <View
                      key={day.date}
                      style={styles.barSlot}
                      accessibilityLabel={`${day.date}: ${views(day.views)}`}
                    >
                      <View
                        style={[
                          styles.bar,
                          {
                            height: `${Math.max(day.views ? 4 : 1, (day.views / maxViews) * 100)}%`,
                            backgroundColor: day.views ? theme.action : theme.border,
                          },
                        ]}
                      />
                    </View>
                  ))}
                </View>
                <View style={styles.axis}>
                  <Text style={styles.muted}>
                    {data.traffic.daily[0]?.date.slice(5).split("-").reverse().join("/")}
                  </Text>
                  <Text style={styles.muted}>Máximo diario: {views(maxViews)}</Text>
                  <Text style={styles.muted}>
                    {data.traffic.daily.at(-1)?.date.slice(5).split("-").reverse().join("/")}
                  </Text>
                </View>
              </>
            ) : (
              <Text style={[styles.muted, { padding: 16 }]}>
                No se registraron vistas en este período.
              </Text>
            )}
          </Section>

          <CardGrid minColumnWidth={340}>
            <Section title={`Pedidos por atender (${pendingTotal})`}>
              <View style={styles.stages}>
                {(["unprepared", "preparing", "ready", "shipped"] as const).map((stage) => (
                  <View
                    key={stage}
                    style={[
                      styles.stage,
                      { flexBasis: panelWidth >= 420 * fontScale ? "25%" : "50%" },
                    ]}
                  >
                    <Text style={styles.stageValue}>{data.pending_orders[stage]}</Text>
                    <Text style={styles.muted}>{STAGE[stage]}</Text>
                  </View>
                ))}
              </View>
              {data.pending_orders.manual_payments ? (
                <Text style={[styles.pad, styles.warn]}>
                  {counted(data.pending_orders.manual_payments, "pago manual", "pagos manuales")}{" "}
                  por verificar.
                </Text>
              ) : null}
              {data.pending_orders.oldest.map((order) => (
                <Pressable
                  key={order.id}
                  accessibilityRole="link"
                  onPress={() =>
                    router.push({ pathname: "/(tabs)/orders", params: { pedido: order.id } })
                  }
                  style={styles.row}
                >
                  <Text style={styles.rowTitle}>
                    Pedido {order.display_id ? `#${order.display_id}` : ""}
                  </Text>
                  <Text style={styles.muted}>
                    {STAGE[order.stage]} ·{" "}
                    {order.hours < 1 ? "hace un momento" : `hace ${age(order.hours)}`}
                  </Text>
                </Pressable>
              ))}
            </Section>

            <Section title="Más vendidos">
              {data.top_products.length ? null : (
                <Text style={[styles.pad, styles.muted]}>Sin ventas en este período.</Text>
              )}
              {data.top_products.map((product, index) => (
                <ProductLine
                  key={product.product_id}
                  product={product}
                  lead={`${index + 1}`}
                  detail={`${units(product.units)} · ${money(product.amount)}`}
                />
              ))}
            </Section>

            <Section title="Productos más vistos">
              <Text style={[styles.pad, styles.muted]}>
                Vistas, clics y pedidos del período. Un producto con muchas vistas y pocos pedidos
                se ve pero no se compra.
              </Text>
              {data.traffic.top_products.length ? null : (
                <Text style={[styles.pad, styles.muted]}>Sin vistas en este período.</Text>
              )}
              {data.traffic.top_products.map((product, index) => (
                <ProductLine
                  key={product.product_id}
                  product={product}
                  lead={`${index + 1}`}
                  detail={`${views(product.views)} · ${counted(product.clicks, "clic", "clics")} · CTR ${
                    product.ctr === null ? "—" : `${product.ctr.toLocaleString("es-ES")} %`
                  } · ${product.add_to_cart} al carrito · ${product.orders} ${
                    product.orders === 1 ? "pedido" : "pedidos"
                  }`}
                />
              ))}
            </Section>

            <Section title="Próximos a agotarse">
              <Text style={[styles.pad, styles.muted]}>
                Sin stock o con menos de {data.thresholds.cover_days} días al ritmo de ventas de los
                últimos 30 días.
              </Text>
              {data.running_out.length ? null : (
                <Text style={[styles.pad, styles.muted]}>Nada a punto de agotarse.</Text>
              )}
              {data.running_out.map((product) => (
                <ProductLine
                  key={product.product_id}
                  product={product}
                  detail={
                    product.available <= 0
                      ? "Agotado"
                      : `${units(product.available)} · ${product.days_left} ${product.days_left === 1 ? "día" : "días"} de stock`
                  }
                  alert={product.available <= 0}
                />
              ))}
            </Section>

            <Section title="Sin rotación">
              <Text style={[styles.pad, styles.muted]}>
                Con stock y sin ventas en {data.thresholds.stale_days} días o más.
              </Text>
              {data.stale_products.length ? null : (
                <Text style={[styles.pad, styles.muted]}>Todo lo que tiene stock se vende.</Text>
              )}
              {data.stale_products.map((product) => (
                <ProductLine
                  key={product.product_id}
                  product={product}
                  detail={`${units(product.available)} · ${
                    product.days_without_sales === null
                      ? "sin ventas en 90 días"
                      : `${product.days_without_sales} días sin vender`
                  }`}
                />
              ))}
            </Section>

            {data.agents ? (
              <Section title="Gestores de venta">
                {data.agents.length ? null : (
                  <Text style={[styles.pad, styles.muted]}>
                    Sin ventas de gestores en este período.
                  </Text>
                )}
                {data.agents.map((agent) => (
                  <View key={agent.agent_id} style={styles.row}>
                    <Text style={styles.rowTitle}>{agent.name}</Text>
                    <Text style={styles.muted}>
                      {agent.count} {agent.count === 1 ? "venta" : "ventas"} · {money(agent.amount)}{" "}
                      · comisión {money(agent.commission)}
                    </Text>
                  </View>
                ))}
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push("/commissions")}
                  style={styles.row}
                >
                  <Text style={styles.link}>Ver comisiones, saldos y retiros</Text>
                </Pressable>
              </Section>
            ) : null}
          </CardGrid>
          <Text style={styles.muted}>
            La rentabilidad se añadirá cuando se registre el coste de compra de los productos.
          </Text>
        </>
      ) : null}
    </OperationList>
  );

  function Kpi({
    compact = false,
    basis = 80,
    label,
    value,
    change,
    detail,
  }: {
    compact?: boolean;
    basis?: number;
    label: string;
    value: string;
    change?: number | null;
    detail?: string;
  }) {
    return (
      <View style={compact ? { flexGrow: 1, flexBasis: basis * fontScale, gap: 4 } : styles.kpi}>
        <Text style={styles.muted}>{label}</Text>
        <Text style={styles.kpiValue}>{value}</Text>
        {change !== undefined ? (
          <Text
            style={[
              styles.change,
              {
                color:
                  change === null ? theme.muted : change >= 0 ? theme.successText : theme.error,
              },
            ]}
          >
            {change === null
              ? "Sin datos del período anterior"
              : `${change >= 0 ? "↑" : "↓"} ${Math.abs(change).toLocaleString("es-ES")} %`}
          </Text>
        ) : null}
        {detail ? <Text style={styles.muted}>{detail}</Text> : null}
      </View>
    );
  }

  /** Public page of a product in Tienda. */
  function openPublic(productId: string) {
    const url = `${STORE_WEB_URL}/product/${encodeURIComponent(productId)}`;
    if (Platform.OS === "web") window.open(url, "_blank", "noopener");
    else void Linking.openURL(url);
  }

  function ProductLine({
    product,
    detail,
    lead,
    alert,
  }: {
    product: ProductRow;
    detail: string;
    lead?: string;
    alert?: boolean;
  }) {
    return (
      <View style={styles.row}>
        <View style={styles.productRow}>
          {lead ? <Text style={styles.lead}>{lead}</Text> : null}
          <View style={styles.thumb}>
            {product.thumbnail ? (
              <Image
                source={{ uri: mediaVariant(product.thumbnail, 400) }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
            ) : null}
          </View>
          <View style={styles.flex}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {product.title}
            </Text>
            <Text style={[styles.muted, alert && styles.alert]}>
              {product.gone ? `${detail} · ya no está en tu tienda` : detail}
            </Text>
          </View>
          <View style={styles.lineActions}>
            <Pressable
              onPress={() => openPublic(product.product_id)}
              accessibilityRole="link"
              accessibilityLabel={`Ver ${product.title} en Tienda`}
              style={({ pressed }) => [styles.lineAction, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.link}>Ver</Text>
            </Pressable>
            {canEditProducts && !product.gone ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/(tabs)/products",
                    params: { q: product.title, edit: product.product_id },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={`Editar ${product.title}`}
                style={({ pressed }) => [styles.lineAction, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.link}>Editar</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    );
  }
}

function DailySales({ days }: { days: Analytics["sales"]["daily"] }) {
  const [chartWidth, setChartWidth] = useState(0);
  const [index, setIndex] = useState<number | null>(null);
  const peak = days.reduce((best, d, i) => (d.amount > (days[best]?.amount ?? 0) ? i : best), 0);
  const max = days[peak]?.amount ?? 0;
  if (max <= 0)
    return (
      <Text style={{ color: colors.dark.action, padding: 20, flexGrow: 1, flexShrink: 1 }}>
        No se registraron ventas en este período.
      </Text>
    );
  const active = index !== null && days[index] ? index : peak;
  const label = (i: number) => days[i].date.slice(5).split("-").reverse().join("/");
  const summary = `${active === peak ? "Máximo diario" : "Ventas"} · ${label(active)}`;
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, paddingHorizontal: 20, paddingBottom: 16 }}>
      <View style={timeline.heading}>
        <View style={{ flex: 1, gap: 3 }} accessibilityLiveRegion="polite">
          <Text style={timeline.label}>{summary}</Text>
          <Text style={timeline.value}>{money(days[active].amount)}</Text>
        </View>
        {([-1, 1] as const).map((step) => (
          <Pressable
            key={step}
            accessibilityRole="button"
            accessibilityLabel={step === 1 ? "Día siguiente" : "Día anterior"}
            disabled={!days[active + step]}
            onPress={() => setIndex(active + step)}
            style={({ pressed }) => [
              timeline.nav,
              { opacity: !days[active + step] ? 0.35 : pressed ? 0.6 : 1 },
            ]}
          >
            <Icon name={step === 1 ? "arrowRight" : "arrowLeft"} color={palette.white} size={19} />
          </Pressable>
        ))}
      </View>
      <Pressable
        accessible={false}
        focusable={false}
        onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
        onPress={(e) => {
          // React Native Web delivers a MouseEvent on click.
          const point = e.nativeEvent;
          const x =
            "offsetX" in point && typeof point.offsetX === "number"
              ? point.offsetX
              : point.locationX;
          if (!chartWidth || !Number.isFinite(x)) return;
          const position = Math.floor((x * days.length) / chartWidth);
          setIndex(Math.max(0, Math.min(days.length - 1, position)));
        }}
        style={timeline.bars}
      >
        <View pointerEvents="none" style={{ flex: 1, flexDirection: "row", height: "100%" }}>
          {days.map((day, i) => (
            <View
              key={day.date}
              style={{ flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center" }}
            >
              <View
                style={{
                  width: "72%",
                  maxWidth: 36,
                  borderRadius: 3,
                  backgroundColor: i === active ? colors.dark.accent : colors.dark.action,
                  opacity: !day.amount ? 0.32 : i === active ? 1 : 0.76,
                  height: `${Math.max(day.amount ? 4 : 1, (day.amount / max) * 100)}%`,
                }}
              />
            </View>
          ))}
        </View>
      </Pressable>
      <View style={timeline.labels}>
        <Text style={timeline.label}>{label(0)}</Text>
        {days.length > 1 && <Text style={timeline.label}>{label(days.length - 1)}</Text>}
      </View>
    </View>
  );
}
const timeline = StyleSheet.create({
  heading: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: palette.nightBlueHover,
  },
  label: { color: colors.dark.action, fontSize: 13 },
  value: {
    color: colors.dark.accent,
    fontSize: 18,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  nav: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  bars: { height: 106, flexDirection: "row", alignItems: "flex-end" },
  labels: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
});

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    summary: {
      backgroundColor: theme.surface,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      overflow: "hidden",
    },
    hero: { backgroundColor: palette.nightBlue },
    sales: { padding: 20, gap: 5 },
    salesLabel: { color: colors.dark.action, fontSize: 14 },
    salesAmount: {
      color: palette.white,
      fontSize: 35,
      fontWeight: "700",
      letterSpacing: -0.6,
      fontVariant: ["tabular-nums"],
    },
    channels: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 14 },
    channel: { flexGrow: 1, flexBasis: 125, gap: 4 },
    channelValue: { fontSize: 17, fontWeight: "600", color: palette.white },
    figures: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 14 },
    toolbar: { marginBottom: 14 },
    cupNote: {
      color: theme.muted,
      fontSize: 13,
      lineHeight: 18,
      paddingHorizontal: 14,
      paddingBottom: 12,
    },
    kpi: {
      padding: 14,
      flexGrow: 1,
      gap: 4,
      borderRadius: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      marginBottom: 0,
    },
    kpiValue: { color: theme.text, fontSize: 20, fontWeight: "700", letterSpacing: -0.5 },
    change: { fontSize: 12, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    warn: { color: theme.error, fontSize: 13, fontWeight: "600" },
    alert: { color: theme.error, fontWeight: "600" },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    lineActions: { flexDirection: "row", gap: 6, marginLeft: 8 },
    lineAction: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
    pad: { paddingHorizontal: 14, paddingTop: 10 },
    chart: {
      height: 140,
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 2,
      paddingHorizontal: 14,
      paddingTop: 14,
    },
    barSlot: { flex: 1, height: "100%", justifyContent: "flex-end" },
    bar: { width: "100%", borderTopLeftRadius: 3, borderTopRightRadius: 3 },
    axis: {
      flexWrap: "wrap",
      gap: 6,
      flexDirection: "row",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    stages: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 6, paddingTop: 12 },
    stage: { flexGrow: 1, paddingVertical: 6, alignItems: "center", gap: 2 },
    stageValue: { color: theme.text, fontSize: 22, fontWeight: "700" },
    row: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 2,
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    productRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    lead: { color: theme.muted, fontSize: 13, fontWeight: "700", width: 18, textAlign: "right" },
    thumb: {
      width: 40,
      height: 40,
      borderRadius: 8,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
    },
    flex: { flex: 1, gap: 2 },
    rowTitle: { color: theme.text, fontSize: 14, fontWeight: "600" },
  });
