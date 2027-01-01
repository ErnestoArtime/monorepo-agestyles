import { PillGroup, useDialog } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { StoreFilter } from "../../components/admin-store-filter";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useAttempt } from "../../hooks/use-attempt";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { serverMessage } from "../../lib/admin";

const AUDIENCES = [
  { value: "open", label: "Tiendas abiertas" },
  { value: "all", label: "Todas, menos las cerradas" },
  { value: "one", label: "Una tienda" },
];

/** Administración → «Escribir a las tiendas» (AG-253): the inbox and the phone of who runs them. */
export default function StoreAnnouncementScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const dialog = useDialog();
  const attempt = useAttempt();
  const { adminRequest } = useAdmin();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("open");
  const [store, setStore] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const written = Boolean(title.trim() || body.trim());
  const problem =
    title.trim().length < 3
      ? "Escribe el título."
      : body.trim().length < 5
        ? "Escribe el texto."
        : audience === "one" && !store
          ? "Elige la tienda."
          : "";

  async function send() {
    const accepted = await dialog.confirm({
      tone: "warning",
      icon: "send",
      title:
        audience === "one"
          ? "¿Enviar el aviso a esta tienda?"
          : audience === "open"
            ? "¿Enviar el aviso a todas las tiendas abiertas?"
            : "¿Enviar el aviso a todas las tiendas?",
      message: "Llega a sus propietarios y a su Administración. Después no se puede retirar.",
      confirmLabel: "Enviar aviso",
    });
    if (!accepted) return;
    setBusy(true);
    setError("");
    try {
      const { stores, people } = await adminRequest<{ stores: number; people: number }>(
        "/admin/agestyles/announcements",
        "POST",
        attempt.mark({
          title: title.trim(),
          body: body.trim(),
          audience: audience === "one" ? store : audience,
        }),
      );
      attempt.done();
      setTitle("");
      setBody("");
      setNotice(
        stores
          ? `Aviso enviado a ${stores} ${stores === 1 ? "tienda" : "tiendas"} (${people} ${people === 1 ? "persona" : "personas"}).`
          : "No se envió: esas tiendas todavía no tienen a nadie en el equipo.",
      );
    } catch (cause) {
      setError(
        serverMessage(cause, "No se pudo confirmar el envío. Vuelve a pulsar: no se duplicará."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <OperationList
      title="Escribir a las tiendas"
      subtitle="Un aviso en su bandeja de Negocio y en su teléfono."
      loading={false}
      error={error}
      save={{
        dirty: written,
        saving: busy,
        title: "Enviar",
        problem: written ? problem : "",
        onSave: () => void send(),
      }}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <Section first icon="send" title="Aviso">
        <View style={styles.form}>
          <Text style={styles.label}>Para</Text>
          <PillGroup
            accessibilityLabel="A quién va el aviso"
            wrap
            value={audience}
            onChange={setAudience}
            options={AUDIENCES}
          />
          {audience === "one" ? <StoreFilter required value={store} onChange={setStore} /> : null}
          <Text style={styles.label}>Título</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            maxLength={80}
            editable={!busy}
            accessibilityLabel="Título del aviso"
            style={styles.input}
          />
          <Text style={styles.label}>Texto</Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            maxLength={600}
            multiline
            editable={!busy}
            accessibilityLabel="Texto del aviso"
            style={[styles.input, styles.multiline]}
          />
          <Text style={styles.muted}>{body.trim().length} de 600 caracteres.</Text>
        </View>
      </Section>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    form: { padding: 14, gap: 10 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600", marginTop: 6 },
    input: { ...theme.field, paddingVertical: 10 },
    multiline: { minHeight: 120, textAlignVertical: "top" },
  });
