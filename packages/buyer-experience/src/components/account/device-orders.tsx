import { errorCause, explainError } from "@agestyles/api-client/error-cause";
import { sendGuestOrdersLink } from "@agestyles/api-client/buyer-order-actions";
import { Icon } from "@agestyles/icons";
import {
  Button,
  Card,
  ConfirmDialog,
  KeyValueRow,
  useToast,
  useUiTheme,
} from "@agestyles/ui-native";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { sdk } from "../../config";
import type { DeviceOrder } from "../../lib/device-orders";
import { deviceOrders } from "../../lib/device-orders-store";
import { formatPrice } from "../../lib/format-price";
import { OrderStoreActions, useStorePhone } from "../order-store-actions";
import { PickupPlace } from "../pickup-place";
import { formatDate } from "./order-group-row";

/** The purchases made on this device without an account (AG-255); null until they are read. */
export function useDeviceOrders() {
  const [orders, setOrders] = useState<DeviceOrder[] | null>(null);
  const reload = useCallback(() => void deviceOrders.list().then(setOrders), []);
  useFocusEffect(reload);
  return { orders, reload };
}

export function DeviceOrders({
  orders,
  signedIn,
  onChanged,
}: {
  orders: DeviceOrder[];
  signedIn: boolean;
  onChanged: () => void;
}) {
  const { color } = useUiTheme();
  const [removing, setRemoving] = useState<DeviceOrder | null>(null);
  if (!orders.length) return null;
  return (
    <View style={styles.list}>
      <Text accessibilityRole="header" style={[styles.heading, { color: color.text }]}>
        Comprado sin cuenta en este dispositivo
      </Text>
      <Text style={{ color: color.muted, lineHeight: 20 }}>
        {signedIn
          ? "Para ver aquí su estado, vincúlalos con el enlace que enviamos a tu correo."
          : "Se guardan solo aquí. La tienda conoce tu pedido por su número."}
      </Text>
      {signedIn ? <LinkGuestOrders /> : null}
      {orders.map((order) => (
        <Card key={order.groupId} style={styles.card}>
          <Text style={{ color: color.muted }}>{formatDate(order.at)}</Text>
          {order.stores.map((store) => (
            <StoreOfOrder key={store.id} store={store} />
          ))}
          {order.total !== null && order.currency ? (
            <KeyValueRow label="Total" value={formatPrice(order.total, order.currency)} />
          ) : null}
          <Button
            title="Quitar de este dispositivo"
            variant="secondary"
            onPress={() => setRemoving(order)}
          />
        </Card>
      ))}
      <ConfirmDialog
        visible={Boolean(removing)}
        tone="danger"
        title="¿Quitar esta compra de aquí?"
        message="El pedido sigue en pie, pero este dispositivo olvidará su número y el contacto de la tienda."
        primary={{
          label: "Quitar",
          onPress: () => {
            const order = removing;
            setRemoving(null);
            if (order) void deviceOrders.remove([order.groupId]).then(onChanged);
          },
        }}
        secondary={{ label: "Conservar", onPress: () => setRemoving(null) }}
        onClose={() => setRemoving(null)}
      />
    </View>
  );
}

function StoreOfOrder({ store }: { store: DeviceOrder["stores"][number] }) {
  const { color } = useUiTheme();
  const phone = useStorePhone(store.id, store.whatsapp);
  return (
    <View style={[styles.store, { borderColor: color.border }]}>
      <View style={styles.name}>
        <Icon name="store" size={18} color={color.muted} />
        <Text style={[styles.strong, { color: color.text }]}>
          {store.name ?? "Tienda"}
          {store.number === null ? "" : ` · Pedido #${store.number}`}
        </Text>
      </View>
      {store.pickup ? <PickupPlace sellerId={store.id} contact /> : null}
      <OrderStoreActions
        phone={phone}
        order={{
          sellerId: store.id,
          name: store.name,
          number: store.number,
          currency: null,
          total: null,
          lines: [],
        }}
      />
    </View>
  );
}

/** Asks for the email that proves the mailbox: knowing the address is not enough. */
export function LinkGuestOrders() {
  const toast = useToast();
  const { color } = useUiTheme();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  if (state === "sent")
    return (
      <Text accessibilityLiveRegion="polite" style={{ color: color.text, lineHeight: 20 }}>
        Si hay pedidos sin cuenta con tu correo, te llegará un enlace en unos minutos. Ábrelo y
        entra con esta cuenta.
      </Text>
    );
  return (
    <Button
      title="Vincular los pedidos que hice sin cuenta"
      variant="secondary"
      loading={state === "sending"}
      onPress={() => {
        setState("sending");
        sendGuestOrdersLink(sdk.client).then(
          () => setState("sent"),
          (cause: { message?: string }) => {
            setState("idle");
            toast.show(
              errorCause(cause) === "refused" && cause.message
                ? cause.message
                : explainError(cause, "No se pudo enviar el enlace. Inténtalo de nuevo."),
              "error",
            );
          },
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  heading: { fontSize: 17, fontWeight: "700" },
  card: { gap: 12 },
  store: { gap: 10, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { flexDirection: "row", alignItems: "center", gap: 8 },
  strong: { flex: 1, fontSize: 15, fontWeight: "600" },
});
