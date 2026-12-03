import { normalizeSubdomain } from "@agestyles/api-client/store-subdomain";
import { Button } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

type Subdomain = {
  requested: string;
  status: "pending" | "approved" | "rejected";
  label: string;
  reason: string | null;
  host: string | null;
};
type Response = { subdomain: Subdomain | null; can_request: boolean; can_edit: boolean };

/** What the form says about the typed name before it is sent; the server checks it again. */
function preview(text: string): { name: string | null; problem: string } {
  if (!text.trim()) return { name: null, problem: "" };
  try {
    return { name: normalizeSubdomain(text), problem: "" };
  } catch (error) {
    return { name: null, problem: error instanceof Error ? error.message : "Nombre no válido." };
  }
}

/**
 * «Mi dirección web» (AG-80): the store asks for its own name. The administration checks that it
 * is free and approves it; until the platform's domain is ready it is only reserved.
 */
export default function StoreSubdomainScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/subdomain"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar tu dirección web."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  const typed = preview(text);

  async function send() {
    if (!typed.name) return;
    setSaving(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/subdomain", "POST", { name: text }));
      setText("");
      setNotice("Petición enviada. La administración la revisará.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo enviar la petición."));
    } finally {
      setSaving(false);
    }
  }

  const current = data?.subdomain;
  return (
    <OperationList
      title="Mi dirección web"
      subtitle="Pide un nombre propio para tu tienda, como lacasita."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
    >
      <Stack.Screen options={{ title: "Mi dirección web" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          {current ? (
            <Section title="Tu petición">
              <View style={styles.form}>
                <Text style={styles.name}>{current.host ?? current.requested}</Text>
                <Text style={styles.label}>{current.label}</Text>
                {current.status === "pending" ? (
                  <Text style={styles.hint}>
                    La administración comprueba que el nombre esté libre y te responderá aquí.
                  </Text>
                ) : null}
                {current.status === "approved" ? (
                  <Text style={styles.hint}>
                    Este nombre quedó reservado para tu tienda.
                    {current.host
                      ? ""
                      : " Aún no está activo: se encenderá cuando la plataforma tenga lista su dirección."}{" "}
                    Mientras tanto, tu enlace de siempre sigue funcionando.
                  </Text>
                ) : null}
                {current.status === "rejected" ? (
                  <Text style={styles.hint}>
                    No se pudo aprobar{current.reason ? `: ${current.reason}` : "."} Puedes pedir
                    otro nombre.
                  </Text>
                ) : null}
              </View>
            </Section>
          ) : null}

          {data.can_edit && data.can_request ? (
            <Section title={current ? "Pedir otro nombre" : "Pedir un nombre"}>
              <View style={styles.form}>
                <View style={styles.field}>
                  <Text style={styles.label}>Nombre de tu tienda</Text>
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="p. ej. lacasita"
                    placeholderTextColor={theme.muted}
                    accessibilityLabel="Nombre de tu dirección web"
                    style={styles.input}
                  />
                </View>
                {typed.name ? (
                  <Text style={styles.hint}>Quedaría como: {typed.name}</Text>
                ) : typed.problem ? (
                  <Text accessibilityRole="alert" style={styles.problem}>
                    {typed.problem}
                  </Text>
                ) : null}
                <Text style={styles.hint}>
                  De 3 a 30 letras o números, sin acentos ni espacios. Algunos nombres están
                  reservados por la plataforma y dos negocios no pueden tener el mismo.
                </Text>
                <View style={styles.actions}>
                  <Button
                    title={saving ? "Enviando…" : "Enviar petición"}
                    disabled={saving || !typed.name}
                    onPress={() => void send()}
                  />
                </View>
              </View>
            </Section>
          ) : !data.can_request ? null : (
            <Text style={styles.hint}>
              Solo el titular o quien gestiona la tienda puede pedir una dirección.
            </Text>
          )}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 10 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    problem: { color: theme.error, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    name: { color: theme.text, fontSize: 20, fontWeight: "700" },
    field: { gap: 6 },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
    },
    actions: { alignItems: "flex-start" },
  });
