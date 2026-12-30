import { explainError } from "@agestyles/api-client/error-cause";
import { Button, useToast } from "@agestyles/ui-native";
import { useState } from "react";
import { Image, Linking, StyleSheet, Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money, shortDate } from "../lib/admin";
import { agreedCup, collectionLabel, type BusinessOrder } from "../lib/order-details";
import { Row, Section } from "./operation-list";

const METHOD: Record<string, string> = {
  transfer: "Transferencia",
  deposit: "Depósito",
  cash: "Efectivo",
  other: "Otra forma de pago",
};

/** How the order is being paid: the pesos agreed, the buyer's proof and who decided (AG-251). */
export function OrderPaymentSection({
  order,
  onConfirm,
  onReject,
  onVoid,
  readReceipt,
}: {
  order: BusinessOrder;
  /** Another way to read the image: the administration has its own route (AG-254). */
  readReceipt?: (paymentId: string) => Promise<{ image_base64: string }>;
  /** Only when this person may decide about the proof waiting. */
  onConfirm?: () => void;
  onReject?: () => void;
  onVoid?: () => void;
}) {
  const { request } = useBusiness();
  const theme = useBusinessTheme();
  const toast = useToast();
  const [image, setImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const cup = agreedCup(order);
  const { payment, rejected, voided, collected, proof } = order;
  if (!cup && !payment) return null;

  async function showReceipt() {
    if (!payment) return;
    setLoading(true);
    try {
      const { image_base64: data } = await (readReceipt
        ? readReceipt(payment.id)
        : request<{ image_base64: string }>(
            `/vendor/agestyles/order-payments/${payment.id}/receipt`,
          ));
      setImage(`data:image/jpeg;base64,${data}`);
    } catch (cause) {
      toast.show(explainError(cause, "No se pudo abrir el comprobante."), "error");
    } finally {
      setLoading(false);
    }
  }
  const decision = voided ?? rejected;
  const link = /^https?:\/\//i.test(payment?.receipt_url ?? "") ? payment!.receipt_url! : null;

  return (
    <Section title="Pago">
      {cup ? (
        <Row
          title={`Acordado en CUP: ${money(cup.amount, "cup")}`}
          detail={[
            cup.rate > 0 ? `Tasa ${cup.rate.toLocaleString("es-ES")}` : "",
            cup.until ? `fijada hasta el ${shortDate(cup.until)}` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      ) : null}
      {payment ? (
        <Row
          title={
            voided
              ? "Cobro anulado"
              : proof === "rejected"
                ? "Comprobante rechazado"
                : proof === "verified"
                  ? "Cobrado"
                  : "El comprador dice que ya pagó"
          }
          detail={[
            `${METHOD[payment.method] ?? "Pago"} · Referencia: ${payment.reference}`,
            payment.sent_at ? shortDate(payment.sent_at) : "",
            payment.notes ? `Nota: ${payment.notes}` : "",
            collected && !voided ? collectionLabel(collected, shortDate) : "",
          ]
            .filter(Boolean)
            .join("\n")}
          trailing={money(payment.amount, payment.currency_code)}
        />
      ) : null}
      {decision ? (
        <Row
          title={`${voided ? "Lo anuló" : "Lo rechazó"} ${decision.by.replace(/^La adm/, "la adm")}`}
          detail={[shortDate(decision.at), decision.reason ? `Motivo: ${decision.reason}` : ""]
            .filter(Boolean)
            .join("\n")}
        />
      ) : null}
      {proof === "pending" ? (
        <Text style={[styles.hint, { color: theme.muted }]}>
          Comprueba en tu cuenta que el dinero llegó antes de confirmarlo.
        </Text>
      ) : null}
      {payment?.has_receipt_image || link || onConfirm || onReject || onVoid ? (
        <View style={styles.actions}>
          {payment?.has_receipt_image ? (
            <Button
              title={image ? "Cerrar comprobante" : "Ver comprobante"}
              icon="image"
              variant="secondary"
              loading={loading}
              onPress={image ? () => setImage(null) : () => void showReceipt()}
            />
          ) : link ? (
            <Button
              title="Abrir comprobante"
              icon="arrowUpRight"
              variant="secondary"
              onPress={() => void Linking.openURL(link).catch(() => undefined)}
            />
          ) : null}
          {image ? (
            <Image
              accessibilityLabel="Imagen del comprobante de pago"
              resizeMode="contain"
              source={{ uri: image }}
              style={styles.image}
            />
          ) : null}
          {onConfirm ? <Button title="Confirmar el pago" onPress={onConfirm} /> : null}
          {onReject ? (
            <Button title="Rechazar comprobante" variant="secondary" onPress={onReject} />
          ) : null}
          {onVoid ? <Button title="Anular cobro" variant="secondary" onPress={onVoid} /> : null}
        </View>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 14, lineHeight: 20, paddingHorizontal: 14, paddingTop: 12 },
  actions: { padding: 14, gap: 10 },
  image: { width: "100%", height: 360 },
});
