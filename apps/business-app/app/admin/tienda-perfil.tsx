import { mediaVariant } from "@agestyles/api-client/media";
import { Button } from "@agestyles/ui-native";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Image, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { adminError, serverMessage } from "../../lib/admin";
import { pickStoreImage, type StoreImage } from "../../lib/store-image";

type Profile = {
  name: string;
  handle: string;
  description: string | null;
  logo: string | null;
  banner: string | null;
  old_handles: string[];
};
type Form = Pick<Profile, "name" | "handle" | "logo" | "banner"> & { description: string };
const formOf = (profile: Profile): Form => ({
  name: profile.name,
  handle: profile.handle,
  description: profile.description ?? "",
  logo: profile.logo,
  banner: profile.banner,
});

/**
 * Administración → Tiendas → «Nombre, logo y dirección» (AG-253). Only here can the address of a
 * store change: the old one keeps leading to it, so what was shared still works.
 */
export default function AdminStoreProfileScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { adminRequest, adminUpload } = useAdmin();
  const { reloadSellers, seller } = useBusiness();
  const path = `/admin/agestyles/stores/${encodeURIComponent(String(id ?? ""))}/profile`;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"" | "save" | StoreImage>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const show = (next: Profile) => {
    setProfile(next);
    setForm(formOf(next));
  };
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show((await adminRequest<{ profile: Profile }>(path)).profile);
    } catch (cause) {
      setError(adminError(cause, "No se pudo cargar la tienda."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest, path]);
  useEffect(() => {
    void load();
  }, [load]);

  const changes =
    profile && form
      ? Object.fromEntries(
          Object.entries(form)
            .map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])
            .filter(([key, value]) => value !== formOf(profile)[key as keyof Form]),
        )
      : {};

  async function save() {
    setBusy("save");
    setError("");
    try {
      show((await adminRequest<{ profile: Profile }>(path, "POST", changes)).profile);
      setNotice("Tienda guardada.");
      if (seller?.id === id) void reloadSellers().catch(() => undefined);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la tienda."));
    } finally {
      setBusy("");
    }
  }

  async function pick(kind: StoreImage) {
    setError("");
    try {
      const file = await pickStoreImage(kind, () => setBusy(kind));
      if (!file) return;
      const { files } = await adminUpload(file);
      if (!files[0]?.url) throw new Error("upload");
      setForm((now) => now && { ...now, [kind]: files[0].url });
    } catch (cause) {
      setError(adminError(cause, "No se pudo subir la imagen. Prueba otra vez."));
    } finally {
      setBusy("");
    }
  }

  return (
    <OperationList
      title={profile ? `Perfil · ${profile.name}` : "Perfil de la tienda"}
      subtitle="Nombre, dirección, logo, portada y descripción que ven los compradores."
      loading={loading}
      error={error}
      onRefresh={() => void load()}
      save={
        form
          ? {
              dirty: Object.keys(changes).length > 0,
              saving: Boolean(busy),
              problem: form.name.trim().length < 2 ? "Escribe el nombre de la tienda." : "",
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
      {form && profile ? (
        <Section first icon="store" title="Perfil">
          <View style={styles.form}>
            <Text style={styles.label}>Nombre</Text>
            <TextInput
              value={form.name}
              onChangeText={(name) => setForm({ ...form, name })}
              maxLength={100}
              accessibilityLabel="Nombre de la tienda"
              style={styles.input}
            />
            <Text style={styles.label}>Dirección (@)</Text>
            <TextInput
              value={form.handle}
              onChangeText={(handle) => setForm({ ...form, handle })}
              maxLength={41}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Dirección pública de la tienda"
              style={styles.input}
            />
            <Text style={styles.muted}>
              Letras sin acentos, números y guiones. Si la cambias, los enlaces y códigos QR que la
              tienda ya repartió seguirán llegando a ella.
              {profile.old_handles.length
                ? ` También responde a: ${profile.old_handles.map((old) => `@${old}`).join(", ")}.`
                : ""}
            </Text>
            <Text style={styles.label}>Descripción</Text>
            <TextInput
              value={form.description}
              onChangeText={(description) => setForm({ ...form, description })}
              maxLength={800}
              multiline
              accessibilityLabel="Descripción de la tienda"
              style={[styles.input, styles.multiline]}
            />
            {(["logo", "banner"] as const).map((kind) => (
              <View key={kind} style={styles.field}>
                <Text style={styles.label}>{kind === "logo" ? "Logo" : "Portada"}</Text>
                {form[kind] ? (
                  <Image
                    source={{ uri: mediaVariant(form[kind]!, 400) }}
                    accessibilityLabel={kind === "logo" ? "Logo actual" : "Portada actual"}
                    style={kind === "logo" ? styles.logo : styles.banner}
                    resizeMode="cover"
                  />
                ) : null}
                <View style={styles.actions}>
                  <Button
                    title={form[kind] ? "Cambiar" : "Subir"}
                    accessibilityLabel={`${form[kind] ? "Cambiar" : "Subir"} ${kind === "logo" ? "logo" : "portada"}`}
                    variant="secondary"
                    loading={busy === kind}
                    disabled={Boolean(busy)}
                    onPress={() => void pick(kind)}
                  />
                  {form[kind] ? (
                    <Button
                      title="Quitar"
                      accessibilityLabel={`Quitar ${kind === "logo" ? "logo" : "portada"}`}
                      variant="secondary"
                      onPress={() => setForm({ ...form, [kind]: null })}
                    />
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </Section>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    form: { padding: 14, gap: 10 },
    field: { gap: 8 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600", marginTop: 6 },
    actions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
    logo: { width: 72, height: 72, borderRadius: 16, backgroundColor: theme.quietSurface },
    banner: {
      width: "100%",
      maxWidth: 420,
      aspectRatio: 16 / 6,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    input: { ...theme.field, paddingVertical: 10 },
    multiline: { minHeight: 96, textAlignVertical: "top" },
  });
