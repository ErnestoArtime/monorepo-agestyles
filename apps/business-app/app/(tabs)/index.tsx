import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { palette, colors } from "@agestyles/design-tokens";
import { useRouter } from "expo-router";
import { Icon, type IconName } from "@agestyles/icons";
import { OperationList, Section, hasPermission } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { memberRoleLabel } from "../../lib/roles";

type Order = {
  id: string;
  status?: string;
  fulfillment_status?: string;
  fulfillments?: { delivered_at?: string | null; canceled_at?: string | null }[];
};
type InventoryItem = {
  id: string;
  location_levels?: { stocked_quantity?: number | null }[];
};
type DashboardData = {
  products: number | null;
  orders: number | null;
  openOrders: number | null;
  inventoryItems: number | null;
  lowStock: number | null;
  partial: boolean;
};

const EMPTY: DashboardData = {
  products: null,
  orders: null,
  openOrders: null,
  inventoryItems: null,
  lowStock: null,
  partial: false,
};

function countOf(
  data: { count?: number; products?: unknown[]; orders?: unknown[]; inventory_items?: unknown[] },
  key: "products" | "orders" | "inventory_items",
) {
  const rows = data[key];
  return typeof data.count === "number" ? data.count : Array.isArray(rows) ? rows.length : 0;
}

export default function OverviewScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { fontScale, width } = useWindowDimensions();
  const router = useRouter();
  const { seller, member, request } = useBusiness();
  const [summary, setSummary] = useState<DashboardData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const canProducts = hasPermission(member, "products");
  const canOrders = hasPermission(member, "orders");
  const canInventory = hasPermission(member, "inventory_items");
  const canManageTeam = Boolean(member?.is_owner || member?.permissions?.members === "manage");

  const load = useCallback(async () => {
    if (!seller) {
      setSummary(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");

    const [productResult, orderResult, stockResult] = await Promise.allSettled([
      canProducts
        ? request<{ count?: number; products?: unknown[] }>("/vendor/products?limit=50&fields=id")
        : Promise.resolve(null),
      canOrders
        ? request<{ count?: number; orders?: Order[] }>(
            "/vendor/orders?limit=50&fields=id,status,fulfillment_status,fulfillments.delivered_at,fulfillments.canceled_at",
          )
        : Promise.resolve(null),
      canInventory
        ? request<{ count?: number; inventory_items?: InventoryItem[] }>(
            "/vendor/inventory-items?limit=50&fields=id,location_levels.stocked_quantity",
          )
        : Promise.resolve(null),
    ]);

    const next: DashboardData = { ...EMPTY };
    const unavailable: string[] = [];
    if (canProducts && productResult.status === "fulfilled" && productResult.value) {
      next.products = countOf(productResult.value, "products");
    } else if (canProducts) unavailable.push("productos");

    if (canOrders && orderResult.status === "fulfilled" && orderResult.value) {
      const orders = orderResult.value.orders ?? [];
      next.orders = countOf(orderResult.value, "orders");
      const allOrdersLoaded =
        typeof orderResult.value.count === "number"
          ? orderResult.value.count <= orders.length
          : orders.length < 50;
      next.openOrders = allOrdersLoaded
        ? orders.filter((order) => {
            const fulfillments = order.fulfillments ?? [];
            return (
              order.status !== "canceled" &&
              !fulfillments.some((item) => item.delivered_at && !item.canceled_at)
            );
          }).length
        : null;
      if (!allOrdersLoaded) next.partial = true;
    } else if (canOrders) unavailable.push("pedidos");

    if (canInventory && stockResult.status === "fulfilled" && stockResult.value) {
      const inventory = stockResult.value.inventory_items ?? [];
      next.inventoryItems = countOf(stockResult.value, "inventory_items");
      const allInventoryLoaded =
        typeof stockResult.value.count === "number"
          ? stockResult.value.count <= inventory.length
          : inventory.length < 50;
      if (allInventoryLoaded) {
        next.lowStock = inventory.filter((item) => {
          const levels = item.location_levels ?? [];
          return (
            levels.length > 0 &&
            levels.reduce((sum, level) => sum + Number(level.stocked_quantity ?? 0), 0) <= 2
          );
        }).length;
      } else next.partial = true;
    } else if (canInventory) unavailable.push("inventario");

    setSummary(next);
    setError(
      unavailable.length
        ? `No se pudieron cargar ${unavailable.join(", ")}. El resto del panel sigue disponible según tus permisos.`
        : "",
    );
    setLoading(false);
  }, [canInventory, canOrders, canProducts, request, seller]);

  useEffect(() => {
    void load();
  }, [load]);

  const alerts = useMemo(() => {
    const items: { title: string; detail: string; icon: IconName; action: () => void }[] = [];
    if (summary.openOrders && summary.openOrders > 0 && canOrders) {
      items.push({
        title: `${summary.openOrders} ${summary.openOrders === 1 ? "pedido necesita" : "pedidos necesitan"} atención`,
        detail: "Revisar pedidos pendientes",
        icon: "list",
        action: () => router.push("/(tabs)/orders"),
      });
    }
    if (summary.lowStock && summary.lowStock > 0 && canInventory) {
      items.push({
        title: `${summary.lowStock} ${summary.lowStock === 1 ? "artículo con" : "artículos con"} stock bajo`,
        detail: "Quedan 2 unidades o menos por artículo.",
        icon: "warehouse",
        action: () => router.push("/(tabs)/inventory"),
      });
    }
    return items;
  }, [canInventory, canOrders, router, summary.lowStock, summary.openOrders]);

  const roleLabel = memberRoleLabel(member);
  const stack = width < 360 || fontScale >= 1.3;
  const links: { title: string; icon: IconName; action: () => void }[] = [];
  if (hasPermission(member, "analytics"))
    links.push({
      title: "Análisis de ventas",
      icon: "chart",
      action: () => router.push("/analytics"),
    });
  if (canInventory)
    links.push({
      title: "Movimientos de inventario",
      icon: "boxes",
      action: () => router.push("/movements"),
    });
  if (canManageTeam)
    links.push({
      title: "Equipo y permisos",
      icon: "userCircle",
      action: () => router.push("/(tabs)/team"),
    });

  return (
    <OperationList
      title="Resumen"
      subtitle=""
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    >
      <View style={[styles.storeCard, width >= 900 && { marginTop: 18 }]}>
        <View style={styles.storeIdentity}>
          <View pointerEvents="none" style={styles.ribbon}>
            <Svg width={stack ? 76 : 114} height="85" viewBox="0 0 128 85">
              <Path d={ribbon} fill="none" stroke={colors.dark.accent} strokeWidth={0.8} />
            </Svg>
          </View>
          <View style={[styles.storeCopy, stack && { paddingRight: 80 }]}>
            <Text style={styles.storeName}>{seller?.name ?? "Tienda"}</Text>
            <Text style={styles.storeRole}>
              {roleLabel}
              {seller?.handle ? ` · @${seller.handle}` : ""}
            </Text>
          </View>
        </View>
        {canOrders || canProducts || canInventory ? (
          <View style={styles.metrics}>
            {canOrders ? (
              <Metric
                label="Pedidos"
                onPress={() => router.push("/(tabs)/orders")}
                largeText={stack}
                value={summary.orders}
                icon="list"
                styles={styles}
              />
            ) : null}
            {canProducts ? (
              <Metric
                label="Productos"
                onPress={() => router.push("/(tabs)/products")}
                largeText={stack}
                value={summary.products}
                icon="package"
                styles={styles}
              />
            ) : null}
            {canInventory ? (
              <Metric
                label="Inventario"
                onPress={() => router.push("/(tabs)/inventory")}
                largeText={stack}
                value={summary.inventoryItems}
                icon="warehouse"
                styles={styles}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {loading ? (
        <View style={styles.loadingState} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={theme.action} />
          <Text style={styles.loadingText}>Actualizando los datos de la tienda…</Text>
        </View>
      ) : null}

      <View style={styles.columns}>
        {(canOrders || canInventory) && (
          <View style={styles.column}>
            {alerts.length ? (
              <Section title="Por atender" plain>
                <View style={styles.alertList}>
                  {alerts.map((alert, i) => (
                    <Pressable
                      key={alert.title}
                      onPress={alert.action}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.alertCard,
                        i > 0 && styles.divider,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.alertIcon,
                          {
                            backgroundColor:
                              alert.icon === "list" ? theme.quietSurface : theme.warningSoft,
                          },
                        ]}
                      >
                        <Icon
                          name={alert.icon}
                          size={19}
                          color={alert.icon === "list" ? theme.action : theme.warning}
                        />
                      </View>
                      <View style={styles.alertCopy}>
                        <Text style={styles.alertTitle}>{alert.title}</Text>
                        <Text style={styles.alertDetail}>{alert.detail}</Text>
                      </View>
                      <Icon name="chevronRight" size={18} color={theme.muted} />
                    </Pressable>
                  ))}
                </View>
              </Section>
            ) : !loading && !error && !summary.partial && (canOrders || canInventory) ? (
              <View style={styles.calmNotice}>
                <Icon name="check" size={18} color={theme.successText} />
                <Text style={styles.calmText}>No hay avisos urgentes para esta tienda.</Text>
              </View>
            ) : null}
            {!loading && summary.partial ? (
              <View style={styles.partialNotice}>
                <Icon name="bell" size={18} color={theme.action} />
                <Text style={styles.calmText}>
                  Hay más registros que los consultados. Abre Pedidos o Inventario para revisar la
                  lista completa.
                </Text>
              </View>
            ) : null}
          </View>
        )}
        {links.length ? (
          <View style={styles.column}>
            <Section title="Accesos rápidos">
              {links.map(({ title, icon, action }, i) => (
                <Pressable
                  key={title}
                  accessibilityRole="link"
                  onPress={action}
                  style={({ pressed }) => [
                    styles.link,
                    i > 0 && styles.divider,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name={icon} size={20} color={theme.action} />
                  <Text style={styles.linkLabel}>{title}</Text>
                  <Icon name="arrowUpRight" size={17} color={theme.muted} />
                </Pressable>
              ))}
            </Section>
          </View>
        ) : null}
      </View>
    </OperationList>
  );
}

// Líneas de la pajarita de AgeStyles. Un solo trazado estático.
const ribbon = Array.from(
  { length: 14 },
  (_, i) =>
    `M2 ${3 + i * 2.7} C48 ${28 + i} 80 ${57 - i} 126 ${82 - i * 2.7} M2 ${82 - i * 2.7} C48 ${57 - i} 80 ${28 + i} 126 ${3 + i * 2.7}`,
).join(" ");
function Metric({
  label,
  value,
  icon,
  onPress,
  largeText,
  styles,
}: {
  label: string;
  value: number | null;
  icon: IconName;
  onPress: () => void;
  largeText: boolean;

  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value === null ? label : `${label}, ${value}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricCard,
        largeText && styles.metricLarge,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.metricHead}>
        <Icon name={icon} size={16} color={colors.dark.accent} />
        <Text style={styles.metricLabel}>{label}</Text>
      </View>
      <Text style={styles.metricValue}>{value === null ? "—" : value}</Text>
    </Pressable>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    columns: { flexDirection: "row", flexWrap: "wrap", columnGap: 24 },
    column: { flexBasis: 340, flexGrow: 1, flexShrink: 1 },
    storeCard: {
      borderRadius: 16,
      backgroundColor: palette.nightBlue,
      overflow: "hidden",
    },
    storeIdentity: {
      minHeight: 108,
      justifyContent: "center",
      paddingHorizontal: 20,
      paddingVertical: 20,
    },
    ribbon: { position: "absolute", right: 14, top: 10, opacity: 0.86 },
    storeCopy: { gap: 5, paddingRight: 114 },
    storeName: { fontSize: 26, fontWeight: "700", letterSpacing: -0.6, color: palette.white },
    storeRole: { fontSize: 13, color: colors.dark.action },
    link: {
      paddingHorizontal: 16,
      minHeight: 58,
      gap: 12,
      alignItems: "center",
      flexDirection: "row",
    },
    linkLabel: { color: theme.text, flex: 1, fontSize: 15, fontWeight: "500" },
    divider: { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
    loadingState: {
      minHeight: 44,
      paddingHorizontal: 3,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
    },
    loadingText: { color: theme.muted, fontSize: 13 },
    metrics: {
      flexDirection: "row",
      flexWrap: "wrap",
      paddingHorizontal: 6,
      backgroundColor: palette.nightBlueHover,
    },
    metricCard: {
      flex: 1,
      minWidth: 88,
      paddingHorizontal: 7,
      paddingVertical: 16,
      gap: 6,
      alignItems: "center",
    },
    metricLarge: {
      flexBasis: "100%",
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    metricHead: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
    metricLabel: { fontSize: 13, color: palette.white, flexShrink: 1 },
    metricValue: {
      fontSize: 27,
      fontWeight: "600",
      color: palette.white,
      fontVariant: ["tabular-nums"],
    },
    alertList: {
      backgroundColor: theme.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: "hidden",
    },
    alertCard: {
      minHeight: 76,
      padding: 16,

      backgroundColor: theme.surface,
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
    },
    alertIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    alertCopy: { flex: 1, gap: 4 },
    alertTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    alertDetail: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    calmNotice: {
      marginTop: 17,
      padding: 16,
      borderRadius: 13,
      backgroundColor: theme.quietSurface,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
    },
    partialNotice: {
      marginTop: 17,
      padding: 16,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
    },
    calmText: { color: theme.muted, flex: 1, fontSize: 13 },
    pressed: { opacity: 0.72 },
  });
