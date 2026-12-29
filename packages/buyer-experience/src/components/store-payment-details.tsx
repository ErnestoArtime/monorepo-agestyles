import {
  accountNumber,
  getOrderPaymentDetails,
  getPurchasePaymentDetails,
  type OrderPaymentDetails,
} from "@agestyles/api-client/store-payment";
import { useToast } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Clipboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { sdk } from "../config";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";

/** The cart of the purchase just made, in memory like its receipt: it proves who bought it. */
let purchase: { groupId: string; cartId: string } | undefined;
export function rememberPurchaseCart(groupId: string, cartId: string) {
  purchase = { groupId, cartId };
}

/** How to pay one of the buyer's own orders (AG-257). Nothing when the store wrote nothing. */
export function StorePaymentDetails({ orderId }: { orderId: string }) {
  const [payment, setPayment] = useState<OrderPaymentDetails | null>(null);
  useEffect(() => {
    let active = true;
    setPayment(null);
    getOrderPaymentDetails(sdk.client, orderId)
      .then((result) => active && setPayment(result))
      // The order still says to agree the payment with the store.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [orderId]);
  return payment ? <Details payment={payment} /> : null;
}

/** The same in the confirmation, also for who bought without an account. */
export function PurchasePaymentDetails({ groupId }: { groupId?: string }) {
  const [payments, setPayments] = useState<OrderPaymentDetails[]>([]);
  useEffect(() => {
    setPayments([]);
    if (!groupId || purchase?.groupId !== groupId) return;
    let active = true;
    getPurchasePaymentDetails(sdk.client, purchase.cartId)
      .then((result) => active && setPayments(result))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [groupId]);
  return payments.map((payment) => (
    <Details key={payment.order_id} payment={payment} named={payments.length > 1} />
  ));
}

function Details({ payment, named }: { payment: OrderPaymentDetails; named?: boolean }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const text = { color: colors.text };
  const muted = { color: colors.icon };
  return (
    <View style={[styles.box, { borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.title, text]}>
        {named && payment.seller_name ? `Cómo pagar a ${payment.seller_name}` : "Cómo pagar"}
      </Text>
      {payment.accepts_cash ? (
        <Text style={text}>La tienda acepta efectivo al recibir el pedido.</Text>
      ) : null}
      {payment.accounts.map((account) => (
        <View key={account.number + account.currency} style={styles.account}>
          <Text style={muted}>Transferencia en {account.currency}</Text>
          <Copyable label="número" value={account.number} shown={accountNumber(account.number)} />
          <Text style={text}>A nombre de {account.holder}</Text>
          {account.phone ? (
            <>
              <Text style={muted}>Teléfono para confirmar</Text>
              <Copyable label="teléfono" value={account.phone} shown={account.phone} />
            </>
          ) : null}
        </View>
      ))}
      {payment.accounts.length ? (
        <Text style={muted}>Comprueba el titular antes de transferir y guarda el comprobante.</Text>
      ) : null}
    </View>
  );
}

function Copyable({ label, value, shown }: { label: string; value: string; shown: string }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const toast = useToast();
  async function copy() {
    try {
      // The clipboard of React Native itself: a separate module would need another APK.
      if (Platform.OS === "web") await navigator.clipboard.writeText(value);
      else Clipboard.setString(value);
      toast.show(label === "número" ? "Número copiado." : "Teléfono copiado.", "success");
    } catch {
      toast.show("No se pudo copiar. Mantén pulsado el texto para seleccionarlo.", "error");
    }
  }
  return (
    <View style={styles.row}>
      <Text selectable style={[styles.value, { color: colors.text }]}>
        {shown}
      </Text>
      <Pressable
        onPress={() => void copy()}
        accessibilityRole="button"
        accessibilityLabel={`Copiar el ${label}`}
        style={({ pressed }) => [
          styles.copy,
          { borderColor: colors.border },
          pressed && { opacity: 0.6 },
        ]}
      >
        <Text style={{ color: colors.tint, fontWeight: "600" }}>Copiar</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  title: { fontSize: 16, fontWeight: "700" },
  account: { gap: 4 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  value: { flexGrow: 1, fontSize: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
  copy: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: "center",
  },
});
