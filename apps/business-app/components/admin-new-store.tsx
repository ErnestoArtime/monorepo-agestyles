import { Button } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { serverMessage } from "../lib/admin";
import { ManagementPanel } from "./management-list";

const EMPTY = { name: "", owner_email: "", whatsapp: "", description: "" };
const FIELDS = [
  { key: "name", label: "Nombre de la tienda", max: 100 },
  { key: "owner_email", label: "Correo de quien será propietario", max: 254, email: true },
  { key: "whatsapp", label: "WhatsApp de la tienda", max: 40, phone: true },
  { key: "description", label: "Qué vende (opcional)", max: 800 },
] as const;

/** «Nueva tienda» for somebody else: it is born open and its owner gets an invitation (AG-253). */
export function AdminNewStore({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (store: { id: string; name: string }) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { adminRequest } = useAdmin();
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setBusy(true);
    setError("");
    try {
      const { store } = await adminRequest<{ store: { id: string; name: string } }>(
        "/admin/agestyles/stores",
        "POST",
        draft,
      );
      onCreated(store);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo crear la tienda. Mira en la lista si ya aparece."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ManagementPanel wide={isWideWeb} title="Nueva tienda" onClose={onClose}>
      <View style={styles.sheet}>
        <Text style={styles.muted}>
          Queda abierta desde ahora. Esa persona recibe por correo la invitación para entrar como
          propietaria.
        </Text>
        {FIELDS.map((field) => (
          <View key={field.key} style={styles.field}>
            <Text style={styles.label}>{field.label}</Text>
            <TextInput
              value={draft[field.key]}
              onChangeText={(value) => setDraft((now) => ({ ...now, [field.key]: value }))}
              maxLength={field.max}
              editable={!busy}
              autoCapitalize={"email" in field ? "none" : "sentences"}
              keyboardType={
                "email" in field ? "email-address" : "phone" in field ? "phone-pad" : "default"
              }
              accessibilityLabel={field.label}
              style={styles.input}
            />
          </View>
        ))}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Button
          title="Crear e invitar"
          loading={busy}
          disabled={
            busy || !draft.name.trim() || !draft.owner_email.trim() || !draft.whatsapp.trim()
          }
          onPress={() => void create()}
        />
      </View>
    </ManagementPanel>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    sheet: { padding: 16, gap: 12 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    input: theme.field,
  });
