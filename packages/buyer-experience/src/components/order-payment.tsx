import { apiMessage, errorCause, explainError } from "@agestyles/api-client/error-cause";
import {
  getOrderSettlement,
  listOrderPayments,
  setOrderSettlement,
  submitOrderPayment,
  type ManualPaymentMethod,
  type OrderSettlement,
  type ManualPaymentProof,
} from "@agestyles/api-client/manual-payments";
import type { BuyerOrderGroupDetail } from "@agestyles/api-client/buyer-orders";
import { buildWhatsAppOrderUrl, listSellerContacts } from "@agestyles/api-client/seller-contacts";
import { Button, KeyValueRow, PillGroup, StatusBadge } from "@agestyles/ui-native";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Linking, StyleSheet, Text, TextInput, View } from "react-native";

import { sdk } from "../config";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { formatPrice } from "../lib/format-price";
import { preparePaymentProof } from "../lib/order-payment";
import { StorePaymentDetails } from "./store-payment-details";

type Order = BuyerOrderGroupDetail["orders"][number];

const MAX_IMAGE_BASE64_LENGTH = Math.ceil((4 * 1024 * 1024) / 3) * 4;
const OPTIONS: { value: ManualPaymentMethod; label: string }[] = [
  { value: "transfer", label: "Transferencia" },
  { value: "deposit", label: "Depósito" },
  { value: "cash", label: "Efectivo" },
  { value: "other", label: "Otro" },
];

export function OrderPayment({
  order,
  onRefresh,
  revision = 0,
}: {
  order: Order;
  onRefresh?: () => void;
  /** Changes when the page is reloaded, so the state of the payment is asked for again. */
  revision?: number;
}) {
  const scheme = useColorScheme();
  const colors = Colors[scheme ?? "light"];
  const [proofs, setProofs] = useState<ManualPaymentProof[] | null>(null);
  const [whatsapp, setWhatsApp] = useState<string | null>(null);
  const [failedToLoad, setFailedToLoad] = useState(false);
  const [settlement, setSettlement] = useState<OrderSettlement | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [method, setMethod] = useState<ManualPaymentMethod>("transfer");
  const [reference, setReference] = useState("");
  const [attachment, setAttachment] = useState<{ image: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const referenceInput = useRef<TextInput>(null);

  const sellerId = order.seller?.id;
  const sellerName = order.seller?.name ?? "la tienda";
  const canSubmit =
    Boolean(sellerId) &&
    Number(order.total) > 0 &&
    !["canceled", "cancelled", "archived"].includes(order.status) &&
    !["captured", "refunded", "partially_refunded", "canceled"].includes(
      order.payment_status ?? "",
    );

  const loadProofs = useCallback(async () => {
    setFailedToLoad(false);
    try {
      const result = await listOrderPayments(sdk.client, order.id);
      setProofs(result.manual_payments);
    } catch {
      setFailedToLoad(true);
    }
  }, [order.id]);

  useEffect(() => {
    void loadProofs();
  }, [loadProofs, revision]);

  useEffect(() => {
    void getOrderSettlement(sdk.client, order.id)
      .then((result) => setSettlement(result.settlement))
      .catch(() => undefined);
  }, [order.id]);

  useEffect(() => {
    if (!sellerId || !canSubmit) return;
    let active = true;
    void listSellerContacts(sdk.client, [sellerId])
      .then((contacts) => {
        const phone = contacts[sellerId]?.whatsappPhone;
        if (!phone || !active) return;
        setWhatsApp(
          buildWhatsAppOrderUrl({
            phone,
            sellerName,
            orderReference: `#${order.display_id}`,
            currencyCode: order.currency_code,
            total: Number(order.total),
            lines: order.items.map((item) => ({ title: item.title, quantity: item.quantity })),
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [canSubmit, order, sellerId, sellerName]);

  const proof =
    proofs?.find((item) => item.status === "verified") ??
    proofs?.find((item) => item.status === "pending") ??
    proofs?.[0];
  const maySend = canSubmit && proofs && !failedToLoad && (!proof || proof.status === "rejected");

  async function chooseCurrency(currency: "usd" | "cup") {
    if (choosing || (currency === "cup") === Boolean(settlement)) return;
    setChoosing(true);
    setError("");
    try {
      const result = await setOrderSettlement(sdk.client, order.id, currency);
      setSettlement(result.settlement);
    } catch (caught) {
      setError(
        apiMessage(caught) ??
          explainError(caught, "No se pudo cambiar la moneda de pago. Inténtalo de nuevo."),
      );
    } finally {
      setChoosing(false);
    }
  }

  async function pickImage() {
    setError("");
    try {
      // The web file chooser needs the original button activation.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 0.8,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64 || asset.base64.length > MAX_IMAGE_BASE64_LENGTH) {
        setAttachment(null);
        setError("Elige una imagen JPG, PNG o WebP de hasta 4 MB.");
        return;
      }
      setAttachment({ image: asset.base64, name: asset.fileName || "Imagen seleccionada" });
    } catch (cause) {
      setError(explainError(cause, "No se pudo abrir la imagen. Inténtalo de nuevo."));
    }
  }

  async function sendProof() {
    if (!maySend || submitting.current || choosing) return;
    // What is missing is said under the button, where the keyboard is.
    Keyboard.dismiss();
    const body = preparePaymentProof(order, settlement, method, reference, attachment?.image);
    if ("error" in body) {
      setError(body.error);
      return;
    }

    submitting.current = true;
    setSending(true);
    setError("");
    try {
      const { manual_payment } = await submitOrderPayment(sdk.client, order.id, body);
      setProofs((previous) => [manual_payment, ...(previous ?? [])]);
      setReference("");
      setAttachment(null);
      setEditing(false);
    } catch (caught) {
      setError(
        errorCause(caught) === "refused"
          ? (apiMessage(caught) ??
              "No se aceptó el comprobante: puede que ya haya uno en revisión para este pedido.")
          : "No se pudo confirmar el envío. Comprueba abajo si tu comprobante aparece antes de enviarlo otra vez.",
      );
      await loadProofs();
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  if (!canSubmit && !proof) return null;

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Pago del pedido
      </Text>
      <KeyValueRow
        label="Importe de esta tienda"
        value={formatPrice(order.total, order.currency_code)}
      />
      {maySend ? (
        <>
          <PillGroup
            accessibilityLabel="Moneda de pago"
            options={[
              { value: "usd", label: "Pagar en USD", disabled: choosing || sending },
              { value: "cup", label: "Pagar en CUP", disabled: choosing || sending },
            ]}
            value={settlement ? "cup" : "usd"}
            onChange={(value) => void chooseCurrency(value as "usd" | "cup")}
          />
          {settlement ? (
            <>
              <KeyValueRow
                label="Importe a pagar"
                value={`${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(settlement.amount)} CUP`}
              />
              <Text style={{ color: colors.icon }}>
                {`Tasa fijada: ${settlement.rate} CUP por USD. El importe no cambia aunque la tasa varíe; válido hasta ${new Date(settlement.valid_until).toLocaleString("es-ES")}.`}
              </Text>
            </>
          ) : null}
        </>
      ) : null}
      {maySend ? <StorePaymentDetails orderId={order.id} /> : null}
      {proof ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.status,
            { padding: 12, borderRadius: 12, backgroundColor: colors.surfaceMuted },
          ]}
        >
          {proof.status === "verified" ? (
            <StatusBadge label="Pago verificado" tone="success" icon="creditCard" />
          ) : proof.status === "pending" ? (
            <StatusBadge label="Comprobante en revisión" tone="neutral" icon="creditCard" />
          ) : (
            <>
              <StatusBadge label="Comprobante rechazado" tone="error" icon="creditCard" />
              {proof.rejection_reason ? (
                <Text style={{ color: colors.text }}>{proof.rejection_reason}</Text>
              ) : null}
            </>
          )}
        </View>
      ) : null}

      {failedToLoad ? (
        <>
          <Text style={{ color: colors.error }}>No se pudo consultar el comprobante.</Text>
          <Button title="Reintentar" variant="secondary" onPress={() => void loadProofs()} />
        </>
      ) : !proofs ? (
        <Text style={{ color: colors.icon }}>Consultando el estado del pago…</Text>
      ) : proof?.status === "pending" ? (
        <Button
          title="Actualizar estado"
          variant="secondary"
          onPress={() => {
            void loadProofs();
            onRefresh?.();
          }}
        />
      ) : maySend ? (
        <>
          <Text style={{ color: colors.icon }}>
            {whatsapp
              ? "Acuerda con la tienda cómo pagar. Después de pagar el importe indicado, envía los datos del pago para su revisión."
              : "Esta tienda no tiene WhatsApp publicado. Acuerda cómo pagar directamente con ella antes de enviar el comprobante."}
          </Text>
          {whatsapp ? (
            <Button
              title="Consultar el pago por WhatsApp"
              variant="secondary"
              onPress={() =>
                void Linking.openURL(whatsapp).catch(() => setError("No se pudo abrir WhatsApp."))
              }
            />
          ) : null}
          {editing ? (
            <>
              <Text style={{ color: colors.text }}>Método de pago</Text>
              <PillGroup
                accessibilityLabel="Método de pago"
                options={OPTIONS.map((option) => ({ ...option, disabled: sending }))}
                value={method}
                onChange={(value) => {
                  setMethod(value);
                  setError("");
                }}
              />
              <Text style={{ color: colors.text }}>
                {method === "cash" ? "A quién pagaste y cuándo" : "Referencia del pago"}
              </Text>
              <TextInput
                ref={referenceInput}
                accessibilityLabel={
                  method === "cash" ? "A quién pagaste y cuándo" : "Referencia del pago"
                }
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={reference}
                onChangeText={(text) => {
                  setReference(text);
                  setError("");
                }}
                editable={!sending}
                maxLength={120}
                autoCorrect={false}
                autoCapitalize="none"
              />
              <Text style={{ color: colors.icon }}>
                {method === "cash"
                  ? "La foto del recibo es opcional. Administración revisará el pago. Si adjuntas una imagen, usa JPG, PNG o WebP de hasta 4 MB."
                  : "Imagen JPG, PNG o WebP de hasta 4 MB."}
              </Text>
              <Button
                title={attachment ? "Cambiar imagen" : "Elegir imagen"}
                variant="secondary"
                disabled={sending}
                onPress={() => void pickImage()}
              />
              {attachment ? <Text style={{ color: colors.text }}>{attachment.name}</Text> : null}
              {attachment && method === "cash" ? (
                <Button
                  title="Quitar imagen"
                  variant="secondary"
                  disabled={sending}
                  onPress={() => setAttachment(null)}
                />
              ) : null}
              <Button
                title="Enviar comprobante"
                disabled={choosing}
                loading={sending}
                onPress={() => void sendProof()}
              />
            </>
          ) : (
            <Button
              title={proof ? "Enviar otro comprobante" : "Informar del pago"}
              onPress={() => setEditing(true)}
            />
          )}
        </>
      ) : null}
      {maySend && error ? (
        <Text accessibilityRole="alert" style={{ color: colors.error }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, gap: 10 },
  heading: { fontSize: 16, fontWeight: "700" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16 },
  status: { alignItems: "flex-start", gap: 6 },
});
