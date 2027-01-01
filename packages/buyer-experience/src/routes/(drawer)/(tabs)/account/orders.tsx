import { errorCause, explainError } from "@agestyles/api-client/error-cause";
import { Button } from "../../../../components/ui/button";
import { Colors } from "../../../../constants/theme";
import { useCustomer } from "../../../../context/customer-context";
import { SessionUnreachable } from "../../../../components/session-unreachable";
import { SkeletonRows } from "@agestyles/ui-native";
import { buyerHref } from "../../../../config";
import type { BuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { AccountNav } from "../../../../components/account/account-nav";
import { useResponsive } from "../../../../hooks/use-responsive";
import { OrderGroupRow } from "../../../../components/account/order-group-row";
import {
  DeviceOrders,
  LinkGuestOrders,
  useDeviceOrders,
} from "../../../../components/account/device-orders";
import { hasGuestLink } from "../../../../lib/guest-link";
import { loadOrderGroups } from "../../../../lib/order-groups";

/** Purchases read at once; the order status is asked for at most 100 orders together. */
const PAGE = 20;

export default function OrdersScreen() {
  const { customer, loading: customerLoading, unreachable, checkSession } = useCustomer();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { isWideWeb } = useResponsive();
  const heading = isWideWeb ? (
    <View style={styles.heading}>
      <AccountNav page="pedidos" />
      <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.text }]}>
        Mis pedidos
      </Text>
    </View>
  ) : null;
  const wide = isWideWeb && styles.contentWide;
  const [orders, setOrders] = useState<BuyerOrderGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const shown = useRef(PAGE);
  const { orders: onDevice, reload: reloadDevice } = useDeviceOrders();
  const [linking, setLinking] = useState(false);
  useEffect(() => {
    void hasGuestLink().then(setLinking);
  }, []);

  const loadOrders = useCallback(
    async (how: "first" | "pull" | "quiet" = "first") => {
      if (how === "pull") setRefreshing(true);
      else if (how === "first") setLoading(true);
      setError(null);
      try {
        const limit = shown.current;
        const groups = await loadOrderGroups({ limit });
        setOrders(groups);
        setMore(groups.length === limit);
      } catch (cause) {
        if (errorCause(cause) === "session") void checkSession();
        setError(
          explainError(
            cause,
            "No se pudieron cargar tus compras. Verifica tu conexión e inténtalo de nuevo.",
          ),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [checkSession],
  );

  useEffect(() => {
    if (customer) void loadOrders();
    else if (!customerLoading) setLoading(false);
  }, [customer, customerLoading, loadOrders]);

  // The order may have moved on, or there may be a new one, since the list was read.
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current && customer) void loadOrders("quiet");
      seen.current = true;
    }, [customer, loadOrders]),
  );

  if (customerLoading || loading) {
    return (
      <ScrollView
        contentContainerStyle={[styles.content, wide, { backgroundColor: colors.background }]}
        accessibilityLabel="Cargando tus compras"
      >
        {customer ? heading : null}
        <SkeletonRows rows={4} />
      </ScrollView>
    );
  }

  if (unreachable) return <SessionUnreachable />;
  if (!customer) {
    return (
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[styles.content, styles.signedOut]}
      >
        <View style={[styles.access, !onDevice?.length && styles.accessAlone]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {linking ? "Entra para vincular tus pedidos" : "Inicia sesión para ver tus compras"}
          </Text>
          {linking ? (
            <Text style={[styles.description, { color: colors.icon }]}>
              Usa el correo con el que compraste. Si todavía no tienes cuenta, créala con ese mismo
              correo.
            </Text>
          ) : null}
          <View style={styles.accessActions}>
            <Button
              title="Iniciar sesión"
              onPress={() =>
                router.push(
                  buyerHref({
                    pathname: "/(drawer)/(tabs)/account/login",
                    params: { volver: "1" },
                  }),
                )
              }
            />
            <Button
              title="Crear cuenta"
              variant="secondary"
              onPress={() =>
                router.push(
                  buyerHref({
                    pathname: "/(drawer)/(tabs)/account/register",
                    params: { volver: "1" },
                  }),
                )
              }
            />
          </View>
        </View>
        <DeviceOrders orders={onDevice ?? []} signedIn={false} onChanged={reloadDevice} />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, wide]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => loadOrders("pull")}
          tintColor={colors.tint}
        />
      }
    >
      {heading}
      {error ? (
        <View style={styles.section}>
          <Text accessibilityRole="alert" style={{ color: colors.error }}>
            {error}
          </Text>
          <Button title="Reintentar" variant="secondary" onPress={() => loadOrders()} />
        </View>
      ) : orders.length === 0 ? (
        <View style={styles.empty}>
          <Text
            accessibilityRole="header"
            style={[styles.title, styles.emptyText, { color: colors.text }]}
          >
            Aún no tienes pedidos
          </Text>
          <Text style={[styles.description, { color: colors.icon }]}>
            Aquí aparecerán los pedidos que hagas con tu sesión iniciada.
          </Text>
          {onDevice?.length ? null : <LinkGuestOrders />}
          <Button
            title="Explorar catálogo"
            onPress={() => router.navigate(buyerHref("/(drawer)/(tabs)/(home)"))}
          />
        </View>
      ) : (
        <View style={styles.list}>
          <View style={isWideWeb ? styles.grid : styles.list}>
            {orders.map((group) => (
              <View key={group.id} style={isWideWeb && styles.cell}>
                <OrderGroupRow group={group} />
              </View>
            ))}
          </View>
          {more ? (
            <Button
              title="Ver compras anteriores"
              variant="secondary"
              loading={loadingMore}
              onPress={() => {
                shown.current += PAGE;
                setLoadingMore(true);
                void loadOrders("quiet").finally(() => setLoadingMore(false));
              }}
            />
          ) : null}
        </View>
      )}
      <DeviceOrders orders={onDevice ?? []} signedIn onChanged={reloadDevice} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: 28, padding: 16, width: "100%", maxWidth: 760, alignSelf: "center" },
  contentWide: { maxWidth: undefined, gap: 20 },
  heading: { gap: 20 },
  pageTitle: { fontSize: 26, fontWeight: "700" },
  list: { gap: 10 },
  // Two columns with a gap of 12; one alone keeps its half.
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -6, rowGap: 12 },
  cell: { width: "50%", paddingHorizontal: 6 },
  rowLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: { gap: 8, paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  rowHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  orderName: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
  total: { fontSize: 16, fontWeight: "600" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14 },
  signedOut: { gap: 28 },
  access: { alignItems: "center", gap: 14, paddingVertical: 16 },
  accessAlone: { flexGrow: 1, justifyContent: "center" },
  accessActions: { width: "100%", maxWidth: 360, gap: 8 },
  empty: {
    flexGrow: 1,
    alignSelf: "center",
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
    maxWidth: 360,
    gap: 12,
  },
  emptyText: { textAlign: "center" },
  title: { fontSize: 22, fontWeight: "700", textAlign: "center" },
  description: { fontSize: 15, lineHeight: 22, textAlign: "center" },
  section: { gap: 16 },
});
