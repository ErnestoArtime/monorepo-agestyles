import { getBuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { useToast } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import { sdk } from "../config";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { createOrderReceiptPdf } from "../lib/order-receipt-pdf";
import { orderSummaryText } from "../lib/order-summary-text";
import { shareText } from "../lib/share-text";
import { Button } from "./ui/button";

export function OrderReceiptButton({
  groupId,
  row = false,
}: {
  groupId: string;
  /** Side by side, where there is room. */
  row?: boolean;
}) {
  const { customer, loading } = useCustomer();
  if (loading || !customer || !/^og_[a-z0-9]{1,64}$/i.test(groupId)) return null;
  return <ReceiptAction key={customer.id + ":" + groupId} groupId={groupId} row={row} />;
}

function ReceiptAction({ groupId, row }: { groupId: string; row: boolean }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const toast = useToast();
  const [pending, setPending] = useState<"pdf" | "text" | null>(null);
  const [error, setError] = useState("");
  const operation = useRef(0);
  const busy = useRef(false);

  useEffect(
    () => () => {
      operation.current++;
    },
    [],
  );

  /** The PDF only exists in the browser: installed apps have no module to share files. */
  async function show(what: "pdf" | "text") {
    if (busy.current) return;
    busy.current = true;
    const ticket = ++operation.current;
    setPending(what);
    setError("");
    try {
      const { order_group } = await getBuyerOrderGroup(sdk.client, groupId);
      if (ticket !== operation.current) return;
      if (what === "text") {
        const result = await shareText("Compra en AgeStyles", orderSummaryText(order_group));
        if (result === "copied") toast.show("Resumen copiado.", "success");
        return;
      }
      const pdf = createOrderReceiptPdf(order_group, groupId);
      const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        const numbers = order_group.orders.map(({ display_id }) => display_id).join("-");
        anchor.download = `AgeStyles-pedido-${numbers}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 15_000);
      }
    } catch {
      if (ticket === operation.current) {
        setError("No se pudo preparar el resumen. Comprueba tu conexión e inténtalo de nuevo.");
      }
    } finally {
      if (ticket === operation.current) {
        busy.current = false;
        setPending(null);
      }
    }
  }

  return (
    <View style={{ gap: 6, flexDirection: row ? "row" : "column" }}>
      <Button
        title="Compartir resumen"
        variant="secondary"
        loading={pending === "text"}
        disabled={Boolean(pending)}
        onPress={() => void show("text")}
      />
      {Platform.OS === "web" ? (
        <Button
          title="Descargar constancia PDF"
          variant="secondary"
          loading={pending === "pdf"}
          disabled={Boolean(pending)}
          onPress={() => void show("pdf")}
        />
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.error }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
