import { buildWhatsAppOrderUrl, listSellerContacts } from "@agestyles/api-client/seller-contacts";
import { useToast } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { sdk } from "../config";
import { useOpenStore } from "./product-extras";
import { Button } from "./ui/button";

export type StoreOrder = {
  sellerId: string;
  name: string | null;
  number: number | null;
  currency: string | null;
  total: number | null;
  lines: { title: string; variant?: string | null; quantity: number }[];
};

/** The WhatsApp message about an order, with what is known of it; null without a valid number. */
export function orderWhatsAppUrl(order: StoreOrder, phone: string | null, ask?: string) {
  if (!phone) return null;
  const about = {
    phone,
    sellerName: order.name ?? "tienda",
    orderReference: order.number === null ? "" : `#${order.number}`,
    currencyCode: order.currency ?? "usd",
    total: order.total,
    lines: order.lines,
  };
  if (!ask && order.lines.length) return buildWhatsAppOrderUrl(about);
  const digits = buildWhatsAppOrderUrl({ ...about, lines: [{ title: "", quantity: 1 }] });
  const text = ask ?? `¡Hola! Te escribo por mi pedido ${about.orderReference} de AgeStyles.`;
  return digits && `${digits.split("?")[0]}?text=${encodeURIComponent(text)}`;
}

/** The store's public WhatsApp, read once; undefined while it is asked for. */
export function useStorePhone(sellerId: string | undefined, known?: string | null) {
  const [phone, setPhone] = useState<string | null | undefined>(known ?? undefined);
  useEffect(() => {
    if (!sellerId) return;
    let active = true;
    void listSellerContacts(sdk.client, [sellerId])
      .then((contacts) => active && setPhone(contacts[sellerId]?.whatsappPhone ?? null))
      // Without connection, the one kept with the purchase is still good.
      .catch(() => active && setPhone((current) => current ?? null));
    return () => {
      active = false;
    };
  }, [sellerId]);
  return phone;
}

/** «Escribir a la tienda» and «Ver tienda» of an order, whatever its state (AG-255). */
export function OrderStoreActions({ order, phone }: { order: StoreOrder; phone?: string | null }) {
  const toast = useToast();
  const openStore = useOpenStore();
  const url = orderWhatsAppUrl(order, phone ?? null);
  return (
    <View style={styles.row}>
      {url ? (
        <Button
          title="Escribir a la tienda"
          variant="secondary"
          style={styles.action}
          onPress={() =>
            void Linking.openURL(url).catch(() => toast.show("No se pudo abrir WhatsApp.", "error"))
          }
        />
      ) : null}
      <Button
        title="Ver tienda"
        variant="secondary"
        style={styles.action}
        onPress={() => openStore({ id: order.sellerId, name: order.name ?? "Tienda" }, "lista")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { flexGrow: 1, flexBasis: 140 },
});
