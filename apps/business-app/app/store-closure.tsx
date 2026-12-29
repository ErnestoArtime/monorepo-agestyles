import { havanaDay } from "@agestyles/api-client/havana";
import { closureReturn } from "@agestyles/api-client/store-closure";
import { AppSwitch } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { AdminCalendar } from "../components/admin-calendar";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { CLOSURE_PATH, type ClosureResponse } from "../hooks/use-store-closure";
import { useUnsaved } from "../hooks/use-unsaved";
import { serverMessage } from "../lib/admin";

/** «Vacaciones y cierre» (AG-257): the products stay on show and nobody can buy them. */
export default function StoreClosureScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<ClosureResponse | null>(null);
  const [closed, setClosed] = useState(false);
  const [backOn, setBackOn] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const today = havanaDay();
  const { dirty, reset } = useUnsaved([closed, backOn, note], Boolean(data));

  const show = useCallback(
    (response: ClosureResponse) => {
      reset();
      setData(response);
      setClosed(Boolean(response.closure));
      setBackOn(response.closure?.back_on ?? "");
      setNote(response.closure?.note ?? "");
    },
    [reset],
  );
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await request<ClosureResponse>(CLOSURE_PATH));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar el cierre de la tienda."));
    } finally {
      setLoading(false);
    }
  }, [request, show]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      show(
        await request<ClosureResponse>(
          CLOSURE_PATH,
          "POST",
          closed ? { closed, back_on: backOn || null, note } : { closed },
        ),
      );
      setNotice(closed ? "Guardado. Tu tienda está cerrada." : "Tu tienda admite pedidos.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar. Inténtalo de nuevo."));
    } finally {
      setSaving(false);
    }
  }

  const editable = Boolean(data?.can_edit) && !saving;
  return (
    <OperationList
      backLabel="Más"
      title="Vacaciones y cierre"
      subtitle="Tus productos se siguen viendo con el aviso, pero nadie puede comprarlos hasta que vuelvas."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      save={
        data?.can_edit
          ? {
              dirty,
              saving,
              problem:
                closed && backOn && backOn <= today
                  ? "La fecha de vuelta tiene que ser de mañana en adelante."
                  : "",
              onSave: () => void save(),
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
        <Section icon="store" title="Cierre temporal">
          <View style={styles.form}>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.label}>Cerrada por ahora</Text>
                <Text style={styles.hint}>
                  Los pedidos que ya tienes siguen su curso: atiéndelos como siempre.
                </Text>
              </View>
              <AppSwitch
                accessibilityLabel="Cerrada por ahora"
                value={closed}
                onValueChange={setClosed}
                disabled={!editable}
              />
            </View>
            {closed ? (
              <>
                <Text style={styles.label}>Día en que vuelves (opcional)</Text>
                {editable ? (
                  <AdminCalendar
                    value={backOn}
                    today={today}
                    onChange={setBackOn}
                    kind="de vuelta"
                  />
                ) : null}
                <Text style={styles.hint}>
                  {backOn
                    ? `${closureReturn({ back_on: backOn, note: null })}: ese día se abre sola, a las 00:00 de La Habana.`
                    : "Sin fecha, seguirá cerrada hasta que la abras tú."}
                </Text>
                <Text style={styles.label}>Mensaje para los compradores (opcional)</Text>
                <TextInput
                  accessibilityLabel="Mensaje para los compradores"
                  value={note}
                  onChangeText={setNote}
                  editable={editable}
                  maxLength={160}
                  multiline
                  placeholder="Por ejemplo: estamos de vacaciones, escríbenos por WhatsApp."
                  placeholderTextColor={theme.muted}
                  style={styles.input}
                />
              </>
            ) : null}
          </View>
        </Section>
      ) : null}
      {data && !data.can_edit ? (
        <Text style={styles.hint}>
          Solo el propietario o la administración de la tienda puede cambiarlo.
        </Text>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    flex: { flex: 1, gap: 2 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    input: { ...theme.field, minHeight: 80, paddingTop: 10, textAlignVertical: "top" },
  });
