import { mediaVariant } from "@agestyles/api-client/media";
import type { SizeGuide } from "@agestyles/api-client/product-page";
import { Button } from "@agestyles/ui-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";
import { photoForm, preparePhoto } from "../lib/photo-upload";

const PATH = "/vendor/agestyles/size-guides";
type Response = { guides: SizeGuide[]; size_types: string[]; can_edit: boolean };
/** By type of size; «» is the one for the sizes without their own. */
type Drafts = Record<string, { text: string; photo: string | null }>;
const EMPTY = { text: "", photo: null };

const toDrafts = (guides: SizeGuide[]): Drafts =>
  Object.fromEntries(
    guides.map(({ size_type, text, photo }) => [size_type ?? "", { text: text ?? "", photo }]),
  );
const toGuides = (drafts: Drafts): SizeGuide[] =>
  Object.entries(drafts)
    .map(([type, { text, photo }]) => ({
      size_type: type || null,
      text: text.trim() || null,
      photo,
    }))
    .filter(({ text, photo }) => text || photo)
    .sort((a, b) => (a.size_type ?? "").localeCompare(b.size_type ?? "", "es"));

/** «Guía de tallas» (AG-256): what the buyer opens next to the sizes of a product. */
export default function StoreSizeGuidesScreen() {
  const { seller } = useBusiness();
  return <SizeGuides key={seller?.id} />;
}

function SizeGuides() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, upload } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const found = await request<Response>(PATH);
      setData(found);
      setDrafts(toDrafts(found.guides));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar las guías de tallas."));
    } finally {
      setLoading(false);
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  const change = (type: string, next: Partial<Drafts[string]>) =>
    setDrafts((current) => ({
      ...current,
      [type]: { ...EMPTY, ...current[type], ...next },
    }));

  async function pick(type: string) {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setUploading(type);
    setError("");
    try {
      const { files } = await upload(await photoForm(await preparePhoto(picked.assets[0])));
      if (!files[0]?.url) throw new Error("upload");
      change(type, { photo: files[0].url });
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo subir la foto. Revisa la conexión."));
    } finally {
      setUploading(null);
    }
  }

  async function save() {
    if (!data) return;
    setSaving(true);
    setError("");
    try {
      const { guides } = await request<{ guides: SizeGuide[] }>(PATH, "POST", {
        guides: toGuides(drafts),
      });
      setData({ ...data, guides });
      setDrafts(toDrafts(guides));
      setNotice("Guía guardada. Se ve junto a las tallas en menos de un minuto.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la guía de tallas."));
    } finally {
      setSaving(false);
    }
  }

  const types = data
    ? [
        "",
        ...new Set([...data.size_types, ...data.guides.flatMap((guide) => guide.size_type ?? [])]),
      ]
    : [];
  const dirty =
    data !== null &&
    JSON.stringify(toGuides(drafts)) !== JSON.stringify(toGuides(toDrafts(data.guides)));
  const editable = Boolean(data?.can_edit) && !saving;
  return (
    <OperationList
      backLabel="Más"
      title="Guía de tallas"
      subtitle="Las medidas que el comprador abre junto a las tallas de tus productos."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      save={
        data?.can_edit
          ? { dirty, saving: saving || uploading !== null, onSave: () => void save() }
          : undefined
      }
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data && !data.can_edit ? (
        <Text style={styles.hint}>
          Solo el propietario o la administración de la tienda puede cambiarla.
        </Text>
      ) : null}
      {types.map((type) => {
        const { text, photo } = drafts[type] ?? EMPTY;
        const name = type || "Todas las tallas";
        return (
          <Section key={type} icon="ruler" title={name}>
            <View style={styles.form}>
              <Text style={styles.hint}>
                {type
                  ? `Se abre en los productos con «${type}».`
                  : "Se abre en las tallas que no tengan su propia guía."}
              </Text>
              <TextInput
                accessibilityLabel={`Medidas de ${name}`}
                value={text}
                onChangeText={(value) => change(type, { text: value })}
                editable={editable}
                maxLength={2000}
                multiline
                placeholder={"S: pecho 88-92 cm\nM: pecho 93-97 cm"}
                placeholderTextColor={theme.muted}
                style={styles.input}
              />
              {photo ? (
                <Image
                  source={{ uri: mediaVariant(photo, 800) }}
                  style={styles.photo}
                  contentFit="contain"
                  accessibilityLabel={`Foto de la guía de ${name}`}
                />
              ) : null}
              {data?.can_edit ? (
                <View style={styles.actions}>
                  <Button
                    title={photo ? "Cambiar foto" : "Añadir foto"}
                    variant="secondary"
                    loading={uploading === type}
                    disabled={!editable || uploading !== null}
                    onPress={() => void pick(type)}
                  />
                  {photo ? (
                    <Button
                      title="Quitar foto"
                      variant="secondary"
                      disabled={!editable || uploading !== null}
                      onPress={() => change(type, { photo: null })}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          </Section>
        );
      })}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    input: { ...theme.field, minHeight: 110, paddingTop: 10, textAlignVertical: "top" },
    photo: {
      width: "100%",
      height: 220,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  });
