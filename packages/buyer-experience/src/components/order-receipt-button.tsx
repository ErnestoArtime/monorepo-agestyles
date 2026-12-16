import { getBuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { useEffect, useRef, useState } from "react";
import { Linking, Platform, Text, View } from "react-native";
import { sdk } from "../config";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { createOrderReceiptPdf } from "../lib/order-receipt-pdf";
import { Button } from "./ui/button";

export function OrderReceiptButton({ groupId }: { groupId: string }) {
  const { customer, loading } = useCustomer();
  if (loading || !customer || !/^og_[a-z0-9]{1,64}$/i.test(groupId)) return null;
  return <ReceiptAction key={customer.id + ":" + groupId} groupId={groupId} />;
}

function ReceiptAction({ groupId }: { groupId: string }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(0);
  const busy = useRef(false);

  useEffect(
    () => () => {
      operation.current++;
    },
    [],
  );

  async function showReceipt() {
    if (busy.current) return;
    busy.current = true;
    const ticket = ++operation.current;
    setPending(true);
    setError("");
    try {
      if (Platform.OS !== "web") {
        // Old native installations have no PDF-sharing module. The normal web session is
        // required in the browser; only the opaque group ID, never a credential, is in the URL.
        await Linking.openURL(
          "https://tienda.eav-labs.com/account/orders/" + encodeURIComponent(groupId),
        );
        return;
      }
      const { order_group } = await getBuyerOrderGroup(sdk.client, groupId);
      if (ticket !== operation.current) return;
      const pdf = createOrderReceiptPdf(order_group, groupId);
      const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = `AgeStyles-constancia-${groupId}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 15_000);
      }
    } catch {
      if (ticket === operation.current) {
        setError("No se pudo abrir la constancia. Comprueba tu conexión y tu sesión de Tienda.");
      }
    } finally {
      if (ticket === operation.current) {
        busy.current = false;
        setPending(false);
      }
    }
  }

  return (
    <View style={{ gap: 6 }}>
      <Button
        title={
          pending
            ? "Preparando constancia…"
            : Platform.OS === "web"
              ? "Descargar constancia PDF"
              : "Abrir constancia en Tienda web"
        }
        variant="secondary"
        disabled={pending}
        onPress={() => void showReceipt()}
      />
      {Platform.OS !== "web" ? (
        <Text style={{ color: colors.icon }}>
          Inicia sesión en el navegador y abre Mis pedidos si se solicita.
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.error }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
