import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  PERIOD_LABEL,
  PERIODS,
  payablePlans,
  planCharge,
  type PaymentMethod,
  type Period,
  type Plan,
} from "@agestyles/api-client/plans";
import { Button, PillGroup } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useAttempt } from "../hooks/use-attempt";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { ManagementPanel } from "./management-list";
import { StoreFilter } from "./admin-store-filter";

/** «Registrar pago»: a plan the store paid in hand or straight to the account (AG-253). */
export function AdminRegisterPayment({
  plans,
  storeId,
  planId,
  busy,
  error,
  onClose,
  onSend,
}: {
  plans: Plan[];
  storeId: string;
  /** The plan it has now, when it can be paid. */
  planId?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSend: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const attempt = useAttempt();
  const payable = payablePlans(plans);
  const [store, setStore] = useState(storeId);
  const [plan, setPlan] = useState<string | null>(
    payable.some(({ id }) => id === planId) ? planId! : null,
  );
  const [period, setPeriod] = useState<Period>("monthly");
  const [currency, setCurrency] = useState<"usd" | "cup">("cup");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const chosen = payable.find(({ id }) => id === plan);
  const usd = chosen ? planCharge(chosen, period, null).usd : null;

  async function send() {
    const body = attempt.mark({
      seller_id: store,
      plan_id: plan,
      period,
      currency,
      method,
      reference: reference.trim(),
      note: note.trim(),
    });
    if (await onSend(body)) attempt.done();
  }

  return (
    <ManagementPanel wide={isWideWeb} title="Registrar pago" onClose={onClose}>
      <View style={styles.sheet}>
        {payable.length ? (
          <>
            <Text style={styles.label}>Tienda</Text>
            <StoreFilter required value={store} onChange={setStore} />
            <Text style={styles.label}>Plan</Text>
            <PillGroup
              accessibilityLabel="Plan que pagó"
              wrap
              value={plan}
              onChange={setPlan}
              options={payable.map(({ id, name }) => ({ value: id, label: name }))}
            />
            <Text style={styles.label}>Período</Text>
            <PillGroup
              accessibilityLabel="Período que pagó"
              value={period}
              onChange={setPeriod}
              options={PERIODS.map((value) => ({ value, label: PERIOD_LABEL[value] }))}
            />
            <Text style={styles.label}>Moneda</Text>
            <PillGroup
              accessibilityLabel="Moneda del pago"
              value={currency}
              onChange={setCurrency}
              options={[
                { value: "cup", label: "CUP" },
                { value: "usd", label: "USD" },
              ]}
            />
            <Text style={styles.label}>Cómo pagó</Text>
            <PillGroup
              accessibilityLabel="Cómo pagó"
              wrap
              value={method}
              onChange={setMethod}
              options={PAYMENT_METHODS.map((value) => ({
                value,
                label: PAYMENT_METHOD_LABEL[value],
              }))}
            />
            <Text style={styles.label}>Referencia{method === "cash" ? " (opcional)" : ""}</Text>
            <TextInput
              value={reference}
              onChangeText={setReference}
              maxLength={80}
              placeholder={method === "cash" ? "p. ej. recibo 15" : "Número de la transferencia"}
              placeholderTextColor={theme.muted}
              accessibilityLabel="Referencia del pago"
              style={styles.input}
            />
            <Text style={styles.label}>Nota (la tienda la ve)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              maxLength={240}
              accessibilityLabel="Nota del pago"
              style={styles.input}
            />
            {usd === null ? null : (
              <Text style={styles.text}>
                {currency === "usd"
                  ? `Se registran ${usd.toLocaleString("es-ES")} USD.`
                  : `Se registran ${usd.toLocaleString("es-ES")} USD en CUP, a la tasa de hoy.`}{" "}
                El plan se alarga desde su fecha de fin, o desde hoy si ya venció.
              </Text>
            )}
          </>
        ) : (
          <Text style={styles.text}>No hay ningún plan con precio. Crea uno en «Planes».</Text>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Button
          title="Registrar pago"
          loading={busy}
          disabled={busy || !store || !plan || (method !== "cash" && reference.trim().length < 3)}
          onPress={() => void send()}
        />
      </View>
    </ManagementPanel>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    sheet: { padding: 16, gap: 10 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600", marginTop: 4 },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    input: theme.field,
  });
