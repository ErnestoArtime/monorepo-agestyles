import { BottomSheet, Button } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useAttempt } from "../hooks/use-attempt";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import {
  COMMISSIONS,
  commissionError,
  money,
  type AgentBalance,
  type SalesAgent,
} from "../lib/commissions";
import { Row, Section } from "./operation-list";

/** What the store owes each agent, and recording what it pays them without a request (AG-252). */
export function AgentPayments({
  agents,
  revision,
  onPaid,
}: {
  agents: SalesAgent[];
  /** Changes when the screen reads its data again. */
  revision: number;
  onPaid: () => void;
}) {
  const theme = useBusinessTheme();
  const { request } = useBusiness();
  const attempt = useAttempt();
  const [, setNotice] = useNotice();
  const [balances, setBalances] = useState<AgentBalance[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [paying, setPaying] = useState<AgentBalance | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setBalances((await request<{ balances: AgentBalance[] }>(COMMISSIONS.balances)).balances);
    } catch {
      setFailed(true);
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load, revision]);

  const nameOf = (id: string) => {
    const agent = agents.find((item) => item.id === id);
    return agent
      ? `${agent.member_email ?? agent.code}${agent.active ? "" : " (inactivo)"}`
      : "Gestor";
  };

  async function pay() {
    if (saving || !paying) return;
    const value = Number(amount.trim().replace(",", "."));
    if (!/^\d+([.,]\d{1,2})?$/.test(amount.trim()) || value <= 0)
      return setError("Escribe un importe en USD mayor que cero.");
    if (value > paying.available)
      return setError(`Le debes ${money(paying.available)}: no puedes registrar más.`);
    setSaving(true);
    setError("");
    try {
      await request(
        COMMISSIONS.withdrawals,
        "POST",
        attempt.mark({
          agent_id: paying.agent_id,
          amount: value,
          note: note.trim() || undefined,
        }),
      );
      attempt.done();
      setPaying(null);
      setNotice("Pago registrado.");
      onPaid();
    } catch (cause) {
      setError(commissionError(cause, "No se pudo registrar el pago. Vuelve a intentarlo."));
    } finally {
      setSaving(false);
    }
  }

  const shown = (balances ?? []).filter(
    ({ agent_id, balance, paid }) =>
      balance || paid || agents.some((agent) => agent.id === agent_id && agent.active),
  );
  return (
    <Section icon="wallet" title="Lo que debes a tus gestores">
      {failed ? (
        <View style={styles.block}>
          <Text accessibilityRole="alert" style={[styles.text, { color: theme.muted }]}>
            No se pudieron cargar los saldos.
          </Text>
          <Button variant="secondary" title="Reintentar" onPress={() => void load()} />
        </View>
      ) : null}
      {balances && !shown.length ? <Row title="Todavía no tienes gestores" /> : null}
      {shown.map((item) => (
        <View key={item.agent_id} style={[styles.agent, { borderBottomColor: theme.border }]}>
          <View style={styles.line}>
            <Text style={[styles.name, { color: theme.text }]}>{nameOf(item.agent_id)}</Text>
            <Text style={[styles.name, { color: theme.text }]}>{money(item.balance)}</Text>
          </View>
          <Text style={[styles.text, { color: theme.muted }]}>
            {[
              item.requested ? `${money(item.requested)} pedidos en un retiro` : "",
              `Pagado hasta hoy: ${money(item.paid)}`,
              item.balance < 0 ? "Se le descontará de sus próximas comisiones" : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {item.available > 0 ? (
            <Button
              variant="secondary"
              title="Registrar pago"
              accessibilityLabel={`Registrar pago a ${nameOf(item.agent_id)}`}
              onPress={() => {
                attempt.done();
                setAmount(item.available.toFixed(2).replace(".", ","));
                setNote("");
                setError("");
                setPaying(item);
              }}
              style={styles.button}
            />
          ) : null}
        </View>
      ))}
      <BottomSheet
        visible={!!paying}
        editor
        title="Registrar pago"
        onClose={() => {
          if (!saving) setPaying(null);
        }}
        footer={
          <Button
            title="Registrar pago"
            loading={saving}
            onPress={() => void pay()}
            style={{ flex: 1 }}
          />
        }
      >
        {paying ? (
          <View style={styles.form}>
            <Text style={[styles.text, { color: theme.text }]}>
              {nameOf(paying.agent_id)}. Regístralo cuando ya le hayas dado el dinero: se descontará
              de su saldo y recibirá un aviso.
            </Text>
            <Text style={[styles.name, { color: theme.text }]}>Importe en USD</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              editable={!saving}
              keyboardType="decimal-pad"
              inputMode="decimal"
              accessibilityLabel="Importe en USD"
              placeholder="0,00"
              placeholderTextColor={theme.placeholderText}
              style={theme.field}
            />
            <Text style={[styles.text, { color: theme.muted }]}>
              Puedes pagar hasta {money(paying.available)}.
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              editable={!saving}
              maxLength={300}
              accessibilityLabel="Nota del pago"
              placeholder="Nota (opcional): transferencia, efectivo…"
              placeholderTextColor={theme.placeholderText}
              style={theme.field}
            />
            {error ? (
              <Text accessibilityRole="alert" style={[styles.text, { color: theme.error }]}>
                {error}
              </Text>
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </Section>
  );
}

const styles = StyleSheet.create({
  block: { padding: 14, gap: 10, alignItems: "stretch" },
  agent: { padding: 14, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  name: { fontSize: 15, fontWeight: "600", flexShrink: 1 },
  text: { fontSize: 14, lineHeight: 20 },
  button: { alignSelf: "flex-start", marginTop: 4 },
  form: { gap: 12 },
});
