import {
  ACCOUNT_CURRENCIES,
  MAX_ACCOUNTS,
  type ManagedStorePayment,
  type PaymentAccount,
} from "@agestyles/api-client/store-payment";
import { AppSwitch, Button, PillGroup, useDialog } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { useUnsaved } from "../hooks/use-unsaved";
import { serverMessage } from "../lib/admin";
import { OperationList, Section } from "./operation-list";

type Account = {
  holder: string;
  number: string;
  currency: PaymentAccount["currency"];
  phone: string;
};
const EMPTY: Account = { holder: "", number: "", currency: "CUP", phone: "" };

/**
 * «Cómo te pagan» (AG-257), for the store and for the administration. The server checks who may
 * change it, keeps every change and tells the owner.
 */
export function StorePaymentEditor({
  title,
  backLabel,
  load,
  save,
}: {
  title: string;
  backLabel: string;
  load: () => Promise<ManagedStorePayment>;
  save: (body: Record<string, unknown>) => Promise<ManagedStorePayment>;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const dialog = useDialog();
  const [data, setData] = useState<ManagedStorePayment | null>(null);
  const [cash, setCash] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const { dirty, reset } = useUnsaved([cash, accounts], Boolean(data));

  const show = useCallback(
    (payment: ManagedStorePayment) => {
      reset();
      setData(payment);
      setCash(payment.accepts_cash);
      setAccounts(payment.accounts.map((row) => ({ ...row, phone: row.phone ?? "" })));
    },
    [reset],
  );
  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await load());
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar cómo te pagan."));
    } finally {
      setLoading(false);
    }
  }, [load, show]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const change = (index: number, patch: Partial<Account>) =>
    setAccounts((all) => all.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function submit() {
    setSaving(true);
    setError("");
    try {
      show(await save({ accepts_cash: cash, accounts }));
      setNotice("Formas de cobro guardadas.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron guardar las formas de cobro."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(index: number) {
    const written = accounts[index].number.trim();
    const accepted =
      !written ||
      (await dialog.confirm({
        tone: "danger",
        title: "¿Quitar esta cuenta?",
        message: "Los compradores dejarán de verla en sus pedidos cuando guardes.",
        confirmLabel: "Quitar cuenta",
      }));
    if (accepted) setAccounts((all) => all.filter((_, i) => i !== index));
  }

  const missing = accounts.findIndex(({ holder, number }) => !holder.trim() || !number.trim());
  const last = data?.changes[0];
  const field = (label: string, props: TextInputProps, hint?: string) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        editable={!saving}
        autoCorrect={false}
        placeholderTextColor={theme.muted}
        style={styles.input}
        {...props}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );

  return (
    <OperationList
      backLabel={backLabel}
      title={title}
      subtitle="El comprador lo ve solo cuando ya ha hecho su pedido. Nunca aparece en la página de la tienda."
      loading={loading && !data}
      error={error}
      onRefresh={() => void refresh()}
      save={
        data
          ? {
              dirty,
              saving,
              problem: missing >= 0 ? "Completa el titular y el número de cada cuenta." : "",
              onSave: () => void submit(),
            }
          : undefined
      }
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <Section icon="coins" title="Efectivo">
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.label}>Acepto efectivo</Text>
                <Text style={styles.hint}>Al entregar o al recoger el pedido.</Text>
              </View>
              <AppSwitch
                accessibilityLabel="Acepto efectivo"
                value={cash}
                onValueChange={setCash}
                disabled={saving}
              />
            </View>
          </Section>
          {accounts.map((account, index) => (
            // Accounts have no identity of their own until they are saved.
            <Section key={index} icon="creditCard" title={`Cuenta ${index + 1}`}>
              <View style={styles.form}>
                <Text style={styles.label}>Moneda</Text>
                <PillGroup
                  accessibilityLabel={`Moneda de la cuenta ${index + 1}`}
                  options={ACCOUNT_CURRENCIES.map((value) => ({ value, label: value }))}
                  value={account.currency}
                  onChange={(value) =>
                    change(index, { currency: value as PaymentAccount["currency"] })
                  }
                />
                {field("Nombre del titular", {
                  value: account.holder,
                  onChangeText: (holder) => change(index, { holder }),
                  autoCapitalize: "words",
                  maxLength: 80,
                  placeholder: "Como aparece en la tarjeta",
                })}
                {field("Número de tarjeta o cuenta", {
                  value: account.number,
                  onChangeText: (number) => change(index, { number }),
                  keyboardType: "number-pad",
                  maxLength: 32,
                  placeholder: "9205 …",
                })}
                {field(
                  "Teléfono para confirmar (opcional)",
                  {
                    value: account.phone,
                    onChangeText: (phone) => change(index, { phone }),
                    keyboardType: "phone-pad",
                    maxLength: 20,
                    placeholder: "+53 5 123 4567",
                  },
                  "El que pide Transfermóvil o EnZona al transferir.",
                )}
                <Button
                  title="Quitar cuenta"
                  variant="secondary"
                  disabled={saving}
                  onPress={() => void remove(index)}
                />
              </View>
            </Section>
          ))}
          {accounts.length < MAX_ACCOUNTS ? (
            <Button
              title={accounts.length ? "Añadir otra cuenta" : "Añadir una cuenta"}
              icon="plus"
              variant="secondary"
              style={styles.add}
              disabled={saving}
              onPress={() => setAccounts([...accounts, EMPTY])}
            />
          ) : null}
          <Text style={[styles.hint, styles.foot]}>
            Cada cambio queda registrado y se avisa al propietario.
            {last
              ? ` Último: ${last.by}, ${new Date(last.at).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })}.`
              : ""}
          </Text>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
    flex: { flex: 1, gap: 2 },
    form: { padding: 14, gap: 12 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    foot: { marginTop: 14 },
    add: { marginTop: 14 },
    input: theme.field,
  });
