import {
  cancelBuyerOrder,
  type BuyerOrderActions,
} from "@agestyles/api-client/buyer-order-actions";
import type { BuyerOrderGroupDetail } from "@agestyles/api-client/buyer-orders";
import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { listOffersById } from "@agestyles/api-client/store";
import { ConfirmDialog, useToast } from "@agestyles/ui-native";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { buyerHref, sdk } from "../config";
import { Colors } from "../constants/theme";
import { useCart } from "../context/cart-context";
import { useRegion } from "../context/region-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { reorderLines } from "../lib/reorder";
import { OrderStoreActions, orderWhatsAppUrl } from "./order-store-actions";
import { Button } from "./ui/button";

type Order = BuyerOrderGroupDetail["orders"][number];
const CANCELED_BY = {
  customer: "Lo cancelaste tú",
  store: "Lo canceló la tienda",
  marketplace: "Lo canceló AgeStyles",
};

/** Write to the store, see it, cancel or buy again: at hand in every state of the order (AG-255). */
export function BuyerOrderTools({
  order,
  actions,
  phone,
  stage,
  onChanged,
}: {
  order: Order;
  /** Null while it is not known what can be done. */
  actions: BuyerOrderActions | null;
  phone: string | null | undefined;
  /** How far the order is: one on its way or delivered is not cancelled, it is returned. */
  stage: string | undefined;
  onChanged: () => void;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  const toast = useToast();
  const { addLines } = useCart();
  const { selectedRegion } = useRegion();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<"cancel" | "reorder" | null>(null);
  const running = useRef(false);
  const about = {
    sellerId: order.seller?.id ?? "",
    name: order.seller?.name ?? null,
    number: order.display_id,
    currency: order.currency_code,
    total: Number(order.total),
    lines: order.items.map(({ title, variant_title, quantity }) => ({
      title,
      quantity,
      variant: variant_title && !/^default/i.test(variant_title) ? variant_title : null,
    })),
  };
  const canceled = order.status === "canceled";
  const sent = /shipped|delivered/.test(stage ?? order.fulfillment_status ?? "");
  const request =
    actions && !actions.can_cancel && !canceled && !sent
      ? orderWhatsAppUrl(
          about,
          phone ?? null,
          `¡Hola! Quiero cancelar mi pedido #${order.display_id} de AgeStyles. ¿Podéis cancelarlo?`,
        )
      : null;

  async function run(what: "cancel" | "reorder", work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(what);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  const cancel = () =>
    run("cancel", async () => {
      try {
        await cancelBuyerOrder(sdk.client, order.id);
        toast.show(`Pedido #${order.display_id} cancelado. La tienda ya lo sabe.`, "success");
      } catch (cause) {
        toast.show(
          apiMessage(cause) ??
            explainError(cause, "No se pudo cancelar el pedido. Inténtalo de nuevo."),
          "error",
        );
      }
      onChanged();
    });

  const reorder = () =>
    run("reorder", async () => {
      try {
        const lines = actions?.lines ?? [];
        const offers = await listOffersById(
          sdk.client,
          lines.flatMap(({ offer_id }) => offer_id ?? []),
          selectedRegion?.id ?? "",
        );
        const plan = reorderLines(lines, offers);
        const failed = plan.add.length ? await addLines(plan.add) : [];
        const added = plan.add.filter(({ offerId }) => !failed.includes(offerId));
        const missing = plan.short || failed.length;
        if (!added.length) {
          toast.show("Ya no queda ninguno de estos productos.", "error");
          return;
        }
        toast.show(
          missing
            ? "Añadimos al carrito lo que queda. Algún producto ya no está o tiene menos unidades."
            : "Productos añadidos al carrito.",
          missing ? "info" : "success",
          {
            label: "Ver carrito",
            onPress: () => router.navigate(buyerHref("/(drawer)/(tabs)/(cart)")),
          },
        );
      } catch (cause) {
        toast.show(
          explainError(cause, "No se pudo añadir al carrito. Inténtalo de nuevo."),
          "error",
        );
      }
    });

  return (
    <View style={styles.tools}>
      {canceled && actions?.cancellation ? (
        <Text style={{ color: colors.text }}>
          {CANCELED_BY[actions.cancellation.by] ?? "Pedido cancelado"}:{" "}
          {actions.cancellation.reason}
        </Text>
      ) : null}
      {about.sellerId ? <OrderStoreActions order={about} phone={phone} /> : null}
      <View style={styles.row}>
        {actions?.lines.some(({ offer_id }) => offer_id) ? (
          <Button
            title="Volver a comprar"
            variant="secondary"
            style={styles.action}
            loading={busy === "reorder"}
            onPress={() => void reorder()}
          />
        ) : null}
        {actions?.can_cancel ? (
          <Button
            title="Cancelar pedido"
            variant="secondary"
            style={styles.action}
            loading={busy === "cancel"}
            onPress={() => setAsking(true)}
          />
        ) : request ? (
          <Button
            title="Pedir cancelación"
            variant="secondary"
            style={styles.action}
            onPress={() =>
              void Linking.openURL(request).catch(() =>
                toast.show("No se pudo abrir WhatsApp.", "error"),
              )
            }
          />
        ) : null}
      </View>
      <ConfirmDialog
        visible={asking}
        tone="danger"
        title={`¿Cancelar el pedido #${order.display_id}?`}
        message="La tienda dejará de prepararlo y sus unidades vuelven a la venta. No se puede deshacer."
        primary={{
          label: "Sí, cancelar",
          onPress: () => {
            setAsking(false);
            void cancel();
          },
        }}
        secondary={{ label: "Conservar el pedido", onPress: () => setAsking(false) }}
        onClose={() => setAsking(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { flexGrow: 1, flexBasis: 140 },
});
