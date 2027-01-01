import { normalizeWhatsAppPhone } from "@agestyles/api-client/whatsapp";
import { Button, BottomSheet, PillGroup, useDialog, useToast } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBackCloses } from "../hooks/use-back-closes";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { adminError, money, SELLER_STATUS, serverMessage, shortDate } from "../lib/admin";
import { refundDue } from "../lib/admin-refund";
import {
  amountDue,
  canCancelOrder,
  currentStage,
  needsCollection,
  ORDER_DETAIL_FIELDS,
  orderTitle,
  type BusinessOrder as Order,
  type PaymentProof,
} from "../lib/order-details";
import { AdminReturns } from "./admin-returns";
import { ManagementPanel } from "./management-list";
import { Row, Section } from "./operation-list";
import { OrderDetails } from "./order-details";
import { OrderPaymentSection } from "./order-proof";
import { ReasonSheet } from "./reason-sheet";

type Store = {
  id: string;
  name: string;
  status: string | null;
  whatsapp: string | null;
  phones: string[];
  email: string | null;
};
type Note = { note: string; by: string | null; at: string } | null;
type State = Pick<Order, "collected" | "payment" | "rejected" | "voided"> & {
  order_id: string;
  status: PaymentProof;
};

const ASK = {
  cancel: {
    title: "¿Por qué se cancela?",
    message:
      "La tienda y el comprador leerán este motivo. Se deshará la preparación y se liberarán las unidades. No se puede deshacer.",
    confirm: "Cancelar pedido",
    suggestions: [
      "La tienda no responde",
      "El comprador lo ha pedido",
      "El producto no se puede vender",
    ],
  },
  reject: {
    title: "¿Por qué se rechaza?",
    message: "El comprador leerá el motivo para corregirlo y enviarlo otra vez.",
    confirm: "Rechazar comprobante",
    suggestions: [
      "El importe no coincide",
      "No se distingue el comprobante",
      "La referencia no coincide",
    ],
  },
  void: {
    title: "¿Por qué se anula el cobro?",
    message: "El cobro queda en el historial como anulado y el pedido vuelve a estar por cobrar.",
    confirm: "Anular cobro",
    suggestions: ["Se verificó por error", "Se ha devuelto el dinero", "El pago no llegó"],
  },
} as const;
const NEXT = {
  pending: "empezar la preparación",
  preparing: "marcarlo como listo",
  ready: "despacharlo",
  dispatched: "marcarlo como entregado",
};
const PREVIOUS = {
  preparing: "sin preparar",
  ready: "en preparación",
  dispatched: "preparado, sin salir",
  delivered: "de camino, sin entregar",
};

/** One order of the marketplace, with everything the administration can do to it (AG-254). */
export function AdminOrder({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const { adminRequest } = useAdmin();
  const dialog = useDialog();
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<keyof typeof ASK | null>(null);
  const [reasonError, setReasonError] = useState("");
  const [collecting, setCollecting] = useState(false);
  const [method, setMethod] = useState<"cash" | "transfer" | "other">("cash");
  const base = `/admin/agestyles/orders/${id}`;

  // «Atrás» closes what is on top, and then the order.
  useBackCloses(() => {
    if (asking) setAsking(null);
    else if (collecting) setCollecting(false);
    else onClose();
  });

  const load = useCallback(async () => {
    try {
      const [detail, payments] = await Promise.all([
        adminRequest<{ order?: Order }>(
          `/admin/orders/${id}?fields=${ORDER_DETAIL_FIELDS},seller.name`,
        ),
        adminRequest<{ order_payments: State[] }>(
          `/admin/agestyles/order-payments?order_id=${id}`,
        ).catch(() => null),
      ]);
      if (!detail.order) throw new Error("Pedido no disponible");
      const { status, collected, payment, rejected, voided } = payments?.order_payments[0] ?? {};
      setOrder({
        ...detail.order,
        // A voided payment leaves the order as if nobody had paid.
        proof: voided ? undefined : status,
        proofUnavailable: !payments,
        collected,
        payment,
        rejected,
        voided,
      });
      setError("");
    } catch (cause) {
      setError(adminError(cause, "No se pudo abrir el pedido."));
    }
  }, [adminRequest, id]);

  useEffect(() => {
    void load();
    adminRequest<{ note: Note; store: Store }>(`${base}/note`)
      .then((data) => {
        setStore(data.store);
        setNote(data.note);
        setText(data.note?.note ?? "");
      })
      .catch(() => toast.show("No se pudieron leer la nota y el contacto de la tienda.", "error"));
  }, [adminRequest, base, load, toast]);

  /** Sends a change once, says how it went and reads the order again. */
  async function act(path: string, body: object, done: string, failure: string) {
    if (busy) return false;
    setBusy(true);
    setReasonError("");
    try {
      await adminRequest(path, "POST", body);
      setAsking(null);
      setCollecting(false);
      toast.show(done, "success");
      onChanged();
      await load();
      return true;
    } catch (cause) {
      const message = serverMessage(cause, failure);
      if (asking) setReasonError(message);
      else toast.show(message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const title = order ? orderTitle(order) : "Detalle del pedido";
  if (!order)
    return (
      <ManagementPanel wide={isWideWeb} fullScreen title={title} onClose={onClose}>
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.pad, styles.text, { color: theme.muted }]}
        >
          {error || "Cargando el detalle…"}
        </Text>
      </ManagementPanel>
    );

  const parcel = order.fulfillments?.find((entry) => !entry.canceled_at && !entry.delivered_at);
  const next = !parcel
    ? "pending"
    : !parcel.packed_at
      ? "preparing"
      : !parcel.shipped_at
        ? "ready"
        : "dispatched";
  const canceled = order.status === "canceled";
  const advances = !canceled && order.fulfillment_status !== "delivered";
  const stage = currentStage(order);
  const due = amountDue(order);
  const refund = refundDue(order);
  const whatsapp = normalizeWhatsAppPhone(store?.whatsapp ?? store?.phones[0]);
  const open = (url: string) =>
    void Linking.openURL(url).catch(() => toast.show("No se pudo abrir la aplicación.", "error"));

  async function advance() {
    const accepted = await dialog.confirm({
      tone: "warning",
      title: "¿Avanzar la entrega?",
      message: `Vas a ${NEXT[next]} en nombre de la tienda. El comprador recibirá el aviso.`,
      confirmLabel: "Avanzar",
    });
    if (accepted)
      await act(
        `${base}/advance`,
        { from: next },
        "Entrega actualizada.",
        "No se pudo avanzar la entrega.",
      );
  }

  async function back() {
    if (!stage) return;
    const accepted = await dialog.confirm({
      tone: "warning",
      title: "¿Volver a la etapa anterior?",
      message: `El pedido quedará ${PREVIOUS[stage.from]}. El comprador lo verá en su pedido.`,
      confirmLabel: "Volver atrás",
    });
    if (accepted)
      await act(
        `${base}/back`,
        { fulfillment_id: stage.id, from: stage.from },
        "Etapa corregida.",
        "No se pudo volver atrás.",
      );
  }

  async function verify() {
    const payment = order?.payment;
    if (!payment) return;
    const accepted = await dialog.confirm({
      tone: "warning",
      title: "¿Verificar el pago?",
      message: `Confirmas que ${store?.name ?? order?.seller?.name ?? "la tienda"} ha recibido ${money(payment.amount, payment.currency_code)} (referencia ${payment.reference}).`,
      confirmLabel: "Sí, verificar",
    });
    if (accepted)
      await act(
        `/admin/manual-payments/${payment.id}/verify`,
        {},
        "Pago verificado.",
        "No se pudo verificar: comprueba que el importe coincide con el pedido.",
      );
  }

  function confirmReason(reason: string) {
    if (!asking) return;
    const [path, body, done] = {
      cancel: [`${base}/cancel`, { reason }, "Pedido cancelado."] as const,
      reject: [
        `/admin/manual-payments/${order?.payment?.id}/reject`,
        { reason },
        "Comprobante rechazado.",
      ] as const,
      void: [
        `${base}/void-payment`,
        { reason, payment_id: order?.payment?.id },
        "Cobro anulado. El pedido vuelve a estar por cobrar.",
      ] as const,
    }[asking];
    void act(path, body, done, "No se pudo guardar. Actualiza el pedido y repítelo.");
  }

  async function saveNote() {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await adminRequest<{ note: Note }>(`${base}/note`, "POST", { note: text });
      setNote(saved.note);
      setText(saved.note?.note ?? "");
      toast.show(saved.note ? "Nota guardada." : "Nota borrada.", "success");
    } catch (cause) {
      toast.show(serverMessage(cause, "No se pudo guardar la nota."), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ManagementPanel wide={isWideWeb} fullScreen title={title} onClose={onClose}>
      <OrderDetails order={order} writer="AgeStyles">
        {refund ? (
          <Section title="Reembolso por hacer">
            <View style={styles.pad}>
              <Text style={[styles.refund, { color: theme.warning }]}>
                {money(refund.amount, refund.currency)}
              </Text>
              <Text style={[styles.text, { color: theme.text }]}>
                Se cobraron {money(refund.paid, refund.currency)} y, tras la devolución, el pedido
                vale {money(order.total, order.currency_code)}. La tienda tiene que devolver la
                diferencia al comprador por su cuenta: aquí no se mueve ningún dinero.
              </Text>
              <Text style={[styles.text, { color: theme.muted }]}>
                Cuando esté hecho, anótalo en la nota interna.
              </Text>
            </View>
          </Section>
        ) : null}
        <OrderPaymentSection
          order={order}
          readReceipt={(payment) => adminRequest(`/admin/manual-payments/${payment}/receipt`)}
          onConfirm={order.proof === "pending" ? () => void verify() : undefined}
          onReject={order.proof === "pending" ? () => setAsking("reject") : undefined}
          onVoid={order.proof === "verified" && !canceled ? () => setAsking("void") : undefined}
        />
        {needsCollection(order) && order.proof !== "pending" ? (
          <Section title="Registrar el cobro">
            <View style={styles.pad}>
              <Text style={[styles.text, { color: theme.muted }]}>
                Si la tienda ya tiene el dinero y no puede anotarlo ella.
              </Text>
              <Button
                title={`Registrar ${money(due.amount, due.currency)}`}
                variant="secondary"
                disabled={busy}
                onPress={() => setCollecting(true)}
              />
            </View>
          </Section>
        ) : null}
        {advances || (stage && !canceled) ? (
          <Section title="Corregir la entrega">
            <View style={styles.pad}>
              {advances ? (
                <Button
                  title={`Avanzar: ${NEXT[next]}`}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void advance()}
                />
              ) : null}
              {stage ? (
                <Button
                  title="Volver a la etapa anterior"
                  icon="history"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void back()}
                />
              ) : null}
            </View>
          </Section>
        ) : null}
        <Section title="Tienda">
          <Row
            title={store?.name ?? order.seller?.name ?? "Tienda"}
            detail={
              store
                ? [
                    SELLER_STATUS[store.status ?? ""]?.label,
                    [...new Set([store.whatsapp, ...store.phones])].filter(Boolean).join(", "),
                    store.email,
                  ]
                    .filter(Boolean)
                    .join("\n")
                : "Cargando el contacto…"
            }
          />
          {store && (whatsapp || store.phones[0] || store.email) ? (
            <View style={[styles.pad, styles.wrap]}>
              {whatsapp ? (
                <Button
                  title="WhatsApp de la tienda"
                  icon="send"
                  variant="secondary"
                  onPress={() =>
                    open(
                      `https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hola, te escribo de AgeStyles por el ${orderTitle(order).toLowerCase()}.`)}`,
                    )
                  }
                />
              ) : null}
              {store.phones[0] ? (
                <Button
                  title="Llamar"
                  icon="phone"
                  variant="secondary"
                  onPress={() => open(`tel:${store.phones[0]}`)}
                />
              ) : null}
              {store.email ? (
                <Button
                  title="Correo"
                  variant="secondary"
                  onPress={() => open(`mailto:${store.email}`)}
                />
              ) : null}
            </View>
          ) : null}
        </Section>
        <Section title="Nota interna">
          <View style={styles.pad}>
            <Text style={[styles.text, { color: theme.muted }]}>
              La leéis la administración y el equipo de la tienda. El comprador no la ve.
            </Text>
            <TextInput
              multiline
              value={text}
              onChangeText={setText}
              accessibilityLabel="Nota interna"
              placeholder="Lo que haya que recordar de este pedido"
              placeholderTextColor={theme.muted}
              style={[theme.field, styles.note]}
            />
            {note ? (
              <Text style={[styles.text, { color: theme.muted }]}>
                {[note.by, shortDate(note.at)].filter(Boolean).join(" · ")}
              </Text>
            ) : null}
            <Button
              title="Guardar nota"
              variant="secondary"
              disabled={busy || text.trim() === (note?.note ?? "")}
              onPress={() => void saveNote()}
            />
          </View>
        </Section>
        {canceled ? null : (
          <AdminReturns key={order.id} id={order.id} onReceived={() => void load()} />
        )}
        {canceled ? null : (
          <Section title="Cancelar pedido">
            <View style={styles.pad}>
              <Text style={[styles.text, { color: theme.muted }]}>
                {canCancelOrder(order)
                  ? "Avisa a la tienda y al comprador con el motivo que escribas."
                  : order.proof === "verified"
                    ? "Está cobrado: anula antes el cobro."
                    : order.proof === "pending"
                      ? "Tiene un comprobante sin revisar: recházalo o verifícalo antes."
                      : "Ya salió hacia el comprador. Vuelve a la etapa anterior si fue un error, o registra una devolución."}
              </Text>
              <Button
                title="Cancelar pedido"
                variant="danger"
                disabled={busy || !canCancelOrder(order)}
                onPress={() => setAsking("cancel")}
              />
            </View>
          </Section>
        )}
      </OrderDetails>
      <ReasonSheet
        visible={!!asking}
        title={asking ? ASK[asking].title : ""}
        message={asking ? ASK[asking].message : ""}
        confirmLabel={asking ? ASK[asking].confirm : ""}
        suggestions={asking ? [...ASK[asking].suggestions] : []}
        busy={busy}
        error={reasonError}
        onConfirm={confirmReason}
        onClose={() => {
          setAsking(null);
          setReasonError("");
        }}
      />
      <BottomSheet
        visible={collecting}
        onClose={() => setCollecting(false)}
        title="¿Cómo se pagó?"
        footer={
          <Button
            title={`Registrar ${money(due.amount, due.currency)}`}
            style={styles.grow}
            loading={busy}
            onPress={() =>
              void act(
                `${base}/collect`,
                { method },
                "Cobro registrado.",
                "No se pudo registrar el cobro.",
              )
            }
          />
        }
      >
        <View style={styles.pad}>
          <PillGroup
            accessibilityLabel="Forma de pago"
            value={method}
            onChange={setMethod}
            options={[
              { value: "cash", label: "Efectivo" },
              { value: "transfer", label: "Transferencia" },
              { value: "other", label: "Otra" },
            ]}
          />
          <Text style={[styles.text, { color: theme.muted }]}>
            Hazlo solo si la tienda confirma que tiene el importe completo. Se avisará al comprador.
          </Text>
        </View>
      </BottomSheet>
    </ManagementPanel>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14, gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  text: { fontSize: 14, lineHeight: 20 },
  refund: { fontSize: 20, fontWeight: "700" },
  note: { minHeight: 88, paddingVertical: 10, textAlignVertical: "top" },
  grow: { flex: 1 },
});
