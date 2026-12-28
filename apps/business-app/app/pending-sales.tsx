import { Button, useDialog } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { money, PAYMENT_LABEL } from "../lib/commissions";
import { saleTotal, type QueuedSale } from "../lib/sales-queue";

const summary = (sale: QueuedSale) =>
  sale.lines.map(({ quantity, title }) => `${quantity} × ${title}`).join(" · ");

/** The sales kept on this phone: what waits for connection and what the server refused (AG-226). */
export default function PendingSalesScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const dialog = useDialog();
  const { offline } = useBusiness();
  const { ready, pending, review, sending, sendNow, discard } = useSalesQueue();
  const [, setNotice] = useNotice();

  async function drop(sale: QueuedSale) {
    const accepted = await dialog.confirm({
      tone: "danger",
      title: `¿Descartar la venta de ${money(saleTotal(sale))}?`,
      message: `${summary(sale)}. Se borrará de este teléfono y no quedará registrada en la tienda.`,
      confirmLabel: "Descartar",
    });
    if (!accepted) return;
    try {
      await discard(sale);
      setNotice("Venta descartada.");
    } catch {
      setNotice("No se pudo descartar. Vuelve a intentarlo.");
    }
  }

  const details = (sale: QueuedSale) => (
    <>
      <Text style={styles.name}>{summary(sale)}</Text>
      <Text style={styles.muted}>
        {[
          new Date(sale.sold_at).toLocaleString("es-ES", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }),
          PAYMENT_LABEL[sale.payment_method],
          money(saleTotal(sale)),
        ].join(" · ")}
      </Text>
    </>
  );

  return (
    <OperationList
      title="Ventas por enviar"
      subtitle="Ventas guardadas en este dispositivo que la tienda todavía no tiene."
      loading={!ready}
      error=""
      empty="No queda ninguna venta por enviar."
      isEmpty={!pending.length && !review.length}
    >
      {review.length ? (
        <Section title={`Por revisar · ${review.length}`}>
          {review.map((sale) => (
            <View key={sale.request_id} style={styles.sale}>
              {details(sale)}
              <Text style={styles.reason}>{sale.reason}</Text>
              <View style={styles.actions}>
                <Button
                  title="Corregir y reenviar"
                  onPress={() =>
                    router.push({ pathname: "/agent-sale", params: { venta: sale.request_id } })
                  }
                />
                <Button title="Descartar" variant="secondary" onPress={() => void drop(sale)} />
              </View>
            </View>
          ))}
        </Section>
      ) : null}
      {pending.length ? (
        <Section title={`Por enviar · ${pending.length}`}>
          {pending.map((sale) => (
            <View key={sale.request_id} style={styles.sale}>
              {details(sale)}
            </View>
          ))}
          <View style={styles.send}>
            <Text style={styles.muted}>
              {offline
                ? "Se enviarán solas cuando vuelva la conexión."
                : "Se envían solas, de la más antigua a la más reciente."}
            </Text>
            <Button
              title="Enviar ahora"
              icon="send"
              loading={sending}
              disabled={offline}
              onPress={() => void sendNow()}
            />
          </View>
        </Section>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    sale: {
      padding: 14,
      gap: 6,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    name: { color: theme.text, fontSize: 15, lineHeight: 21, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    reason: { color: theme.error, fontSize: 14, lineHeight: 20 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
    send: { padding: 14, gap: 10 },
  });
