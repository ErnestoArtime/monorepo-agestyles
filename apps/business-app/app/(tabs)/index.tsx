import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { palette, colors } from "@agestyles/design-tokens";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { Button } from "@agestyles/ui-native";
import { Icon, type IconName } from "@agestyles/icons";
import { OperationList, Section, hasPermission } from "../../components/operation-list";
import { freeUnits } from "../../lib/stock-edit";
import { StoreClosedBanner } from "../../components/store-closed-banner";
import {
  hasPendingOrders,
  PendingOrdersSection,
  type PendingOrders,
} from "../../components/pending-orders";
import { SalesToday } from "../../components/sales-today";
import { useStockAlert } from "../../hooks/use-stock-alert";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { memberRoleLabel } from "../../lib/roles";
import { managesStore } from "../../lib/sections";
import { fetchAll } from "../../lib/pages";

type InventoryItem = {
  id: string;
  location_levels?: { stocked_quantity?: number | null; reserved_quantity?: number | null }[];
};
type DashboardData = {
  products: number | null;
  orders: PendingOrders | null;
  inventoryItems: number | null;
  /** Units left of each item that has a warehouse. */
  units: number[] | null;
  /** It sells and the buyer has no WhatsApp or phone to agree the payment (AG-213). */
  noContact: boolean;
  partial: boolean;
};

const EMPTY: DashboardData = {
  products: null,
  orders: null,
  inventoryItems: null,
  units: null,
  noContact: false,
  partial: false,
};

export default function OverviewScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { fontScale, width } = useWindowDimensions();
  const router = useRouter();
  const { seller, sellers, member, request, reloadSellers } = useBusiness();
  const [summary, setSummary] = useState<DashboardData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { threshold } = useStockAlert();
  const canProducts = hasPermission(member, "products");
  const canOrders = hasPermission(member, "orders");
  const canInventory = hasPermission(member, "inventory_items");
  const manages = managesStore(member);
  const canManageTeam = Boolean(member?.is_owner || member?.permissions?.members === "manage");

  const load = useCallback(async () => {
    if (!seller) {
      setSummary(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");

    const [productResult, orderResult, stockResult, infoResult] = await Promise.allSettled([
      canProducts
        ? request<{ count?: number; products?: unknown[] }>("/vendor/products?limit=50&fields=id")
        : Promise.resolve(null),
      canOrders
        ? request<{ summary: PendingOrders }>("/vendor/agestyles/orders/summary")
        : Promise.resolve(null),
      canInventory
        ? fetchAll<InventoryItem>(
            request,
            "/vendor/inventory-items?fields=id,location_levels.stocked_quantity,location_levels.reserved_quantity",
            "inventory_items",
          )
        : Promise.resolve(null),
      manages
        ? request<{ info: { whatsapp: string | null; phones: string[] } }>(
            "/vendor/agestyles/store-info",
          )
        : Promise.resolve(null),
    ]);

    const next: DashboardData = { ...EMPTY };
    const unavailable: string[] = [];
    if (canProducts && productResult.status === "fulfilled" && productResult.value) {
      next.products = productResult.value.count ?? productResult.value.products?.length ?? 0;
    } else if (canProducts) unavailable.push("productos");

    if (canOrders && orderResult.status === "fulfilled" && orderResult.value) {
      next.orders = orderResult.value.summary;
    } else if (canOrders) unavailable.push("pedidos");

    if (canInventory && stockResult.status === "fulfilled" && stockResult.value) {
      const { rows, complete } = stockResult.value;
      next.inventoryItems = rows.length;
      next.units = rows.flatMap(({ location_levels: levels }) =>
        levels?.length ? [levels.reduce((sum, level) => sum + (freeUnits(level) ?? 0), 0)] : [],
      );
      if (!complete) next.partial = true;
    } else if (canInventory) unavailable.push("inventario");

    // Only a reminder: if it cannot be read, nothing is said.
    const info = infoResult.status === "fulfilled" ? infoResult.value?.info : null;
    next.noContact = Boolean(info && !info.whatsapp && !info.phones.length);

    setSummary(next);
    setError(
      unavailable.length
        ? `No se pudieron cargar ${unavailable.join(", ")}. El resto del panel sigue disponible según tus permisos.`
        : "",
    );
    setLoading(false);
  }, [canInventory, canOrders, canProducts, manages, request, seller]);

  // Again on coming back: after cancelling an order it still counted it (AG-203).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // A store waiting for approval learns here that it was approved.
  const status = sellers.find(({ id }) => id === seller?.id)?.status;
  const pending = status === "pending_approval";
  useFocusEffect(
    useCallback(() => {
      if (pending) void reloadSellers().catch(() => undefined);
    }, [pending, reloadSellers]),
  );
  const starting = !loading && !error && manages && summary.products === 0;
  // Approved and ready, but nobody has bought yet: what is missing is that people know (AG-253).
  const unsold =
    status === "open" &&
    !loading &&
    !error &&
    manages &&
    !starting &&
    Boolean(summary.products) &&
    summary.orders?.orders === 0;

  const alerts = useMemo(() => {
    const items: { title: string; detail: string; icon: IconName; action: () => void }[] = [];
    if (summary.noContact && summary.products) {
      items.push({
        title: "Tu tienda no tiene WhatsApp ni teléfono",
        detail:
          "El comprador no puede acordar el pago contigo. Lo necesitas para poner más productos a la venta.",
        icon: "bell",
        action: () => router.push("/store-info"),
      });
    }
    // The same number the store chose for its notices (AG-238).
    const short = summary.units?.filter((units) => units <= threshold).length ?? 0;
    if (short && canInventory) {
      const one = short === 1;
      items.push({
        title: threshold
          ? `${short} ${one ? "artículo con" : "artículos con"} pocas existencias`
          : `${short} ${one ? "artículo agotado" : "artículos agotados"}`,
        detail: threshold
          ? `${threshold === 1 ? "Queda 1 unidad" : `Quedan ${threshold} unidades`} o menos por artículo.`
          : "Sin unidades para vender.",
        icon: "warehouse",
        action: () => router.push(`/(tabs)/inventory${threshold ? "" : "?stock=empty"}`),
      });
    }
    return items;
  }, [canInventory, router, summary.units, threshold, summary.noContact, summary.products]);

  const roleLabel = memberRoleLabel(member);
  // Android reports 1.3 as 1.2999…: the same step as the rest of the app.
  const stack = width < 360 || fontScale >= 1.2;
  const links: { title: string; icon: IconName; action: () => void }[] = [];
  if (hasPermission(member, "orders"))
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
          <Text style={styles.storeName}>{seller?.name ?? "Tienda"}</Text>
          <Text style={styles.storeRole}>
            {roleLabel}
            {seller?.handle ? ` · @${seller.handle}` : ""}
          </Text>
        </View>
        {canOrders || canProducts || canInventory ? (
          <View style={styles.metrics}>
            {canOrders ? (
              <Metric
                label="Pedidos"
                onPress={() => router.push("/(tabs)/orders")}
                largeText={stack}
                value={summary.orders?.orders ?? null}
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
      <StoreClosedBanner />
      {pending || starting ? (
        <View style={styles.welcome}>
          <Text style={styles.alertTitle}>
            {pending ? "Tu tienda está pendiente de aprobación" : "Prepara tu tienda para vender"}
          </Text>
          <Text style={styles.alertDetail}>
            {pending
              ? "AgeStyles la está revisando. Los compradores la verán cuando se apruebe; mientras tanto puedes dejarla lista."
              : "Completa el perfil, el contacto y la entrega, y añade tu primer producto."}
          </Text>
          {manages ? (
            <Button title="Ver los pasos" onPress={() => router.push("/store-setup")} />
          ) : null}
        </View>
      ) : null}
      {unsold && seller ? (
        <View style={styles.welcome}>
          <Text style={styles.alertTitle}>Tu tienda está abierta</Text>
          <Text style={styles.alertDetail}>
            Comparte el enlace o el QR para conseguir tu primera venta.
          </Text>
          <View style={styles.storeActions}>
            {(
              [
                {
                  title: "Compartir",
                  label: "Compartir mi tienda",
                  icon: "share",
                  action: () => router.push("/store-share"),
                },
                {
                  title: "Ver tienda",
                  label: "Ver mi tienda",
                  icon: "store",
                  action: () =>
                    router.push({
                      pathname: "/tienda/(drawer)/(tabs)/(home)",
                      params: { filtro: "tienda", tienda: seller.id, nombre: seller.name },
                    } as unknown as Href),
                },
                {
                  title: "Pasos",
                  label: "Revisar los pasos",
                  icon: "listChecks",
                  action: () => router.push("/store-setup"),
                },
              ] as const
            ).map(({ title, label, icon, action }) => (
              <Pressable
                key={icon}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={action}
                style={({ pressed }) => [styles.storeAction, pressed && styles.pressed]}
              >
                <Icon name={icon} size={20} color={theme.action} />
                <Text style={styles.storeActionText}>{title}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      {loading ? (
        <View style={styles.loadingState} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={theme.action} />
          <Text style={styles.loadingText}>Actualizando los datos de la tienda…</Text>
        </View>
      ) : null}

      <View style={styles.columns}>
        {(canOrders || canInventory) && (
          <View style={styles.column}>
            {canOrders ? <SalesToday /> : null}
            <PendingOrdersSection summary={summary.orders} />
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
            ) : !hasPendingOrders(summary.orders) &&
              !loading &&
              !error &&
              !summary.partial &&
              !pending &&
              !starting &&
              (canOrders || canInventory) ? (
              <View style={styles.calmNotice}>
                <Icon name="check" size={18} color={theme.successText} />
                <Text style={styles.calmText}>No hay avisos urgentes para esta tienda.</Text>
              </View>
            ) : null}
            {!loading && summary.partial ? (
              <View style={styles.partialNotice}>
                <Icon name="bell" size={18} color={theme.action} />
                <Text style={styles.calmText}>
                  Hay más registros que los consultados. Abre Inventario para revisar la lista
                  completa.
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
                  accessibilityRole="button"
                  onPress={action}
                  style={({ pressed }) => [
                    styles.link,
                    i > 0 && styles.divider,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name={icon} size={20} color={theme.action} />
                  <Text style={styles.linkLabel}>{title}</Text>
                  <Icon name="chevronRight" size={18} color={theme.muted} />
                </Pressable>
              ))}
            </Section>
          </View>
        ) : null}
      </View>
    </OperationList>
  );
}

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
      gap: 5,
      justifyContent: "center",
      paddingHorizontal: 20,
      paddingVertical: 20,
    },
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
    storeActions: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
    storeAction: {
      flexGrow: 1,
      flexBasis: 72,
      minHeight: 56,
      paddingVertical: 6,
      justifyContent: "center",
      alignItems: "center",
      gap: 4,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    storeActionText: { fontSize: 13, fontWeight: "600", color: theme.action, textAlign: "center" },
    welcome: {
      gap: 10,
      padding: 16,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.quietSurface,
      marginTop: 14,
      marginBottom: 14,
    },
    calmText: { color: theme.muted, flex: 1, fontSize: 13 },
    pressed: { opacity: 0.72 },
  });
