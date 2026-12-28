import { Button } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Linking, Platform, Share, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { usePlan } from "../hooks/use-plan";
import { apiMessage } from "@agestyles/api-client/error-cause";
import { aiErrorMessage } from "../lib/ai-errors";
import { managesStore } from "../lib/sections";

/**
 * «Texto para anunciar» (AG-228): a message for WhatsApp or Facebook with one to ten published
 * products. The server puts the real price and the link; here it can be edited before sharing.
 * Shows nothing to who cannot use the AI of the store.
 */
export function AnnounceText({ productIds }: { productIds: string[] }) {
  const { request, member } = useBusiness();
  const plan = usePlan();
  const theme = useBusinessTheme();
  const [text, setText] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const key = productIds.join(",");
  // A text written for other products carries their prices.
  useEffect(() => {
    setText("");
    setError("");
  }, [key]);
  if (!productIds.length || !managesStore(member) || !plan.has("ai_studio")) return null;

  async function write() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ text: string; ai: boolean; left: number }>(
        "/vendor/agestyles/ai-studio/announce",
        "POST",
        { product_ids: productIds },
      );
      setText(result.text);
      setLeft(result.left);
      setNotice(result.ai ? "" : "La IA no respondió: el texto usa tus descripciones.");
    } catch (cause) {
      setError(
        apiMessage(cause) ??
          aiErrorMessage(cause, "No se pudo preparar el anuncio. Inténtalo de nuevo."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      if (Platform.OS === "web") {
        await navigator.clipboard.writeText(text);
        setNotice("Texto copiado.");
      } else {
        // Phones copy from the share sheet, as in the rest of the app.
        await Share.share({ message: text });
      }
    } catch {
      setError("No se pudo copiar. Selecciona el texto y cópialo.");
    }
  }

  const note = { color: theme.muted, fontSize: 13, lineHeight: 19 };
  return (
    <View style={{ gap: 10 }}>
      <Button
        icon="edit"
        variant="secondary"
        title={busy ? "Escribiendo…" : text ? "Escribir otro texto" : "Texto para anunciar con IA"}
        loading={busy}
        onPress={() => void write()}
      />
      {error ? (
        <Text accessibilityRole="alert" style={{ color: theme.error, fontSize: 14 }}>
          {error}
        </Text>
      ) : null}
      {text ? (
        <>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            maxLength={5000}
            textAlignVertical="top"
            accessibilityLabel="Texto para anunciar"
            style={{ ...theme.field, minHeight: 160, paddingVertical: 11, lineHeight: 22 }}
          />
          <Text style={note}>
            Lo escribe una IA y puede equivocarse: revísalo antes de publicarlo.
            {left === null ? "" : ` Usos de la IA que quedan este mes: ${left}.`}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Button
              title={Platform.OS === "web" ? "Copiar" : "Copiar o compartir"}
              variant="secondary"
              style={{ flexGrow: 1 }}
              onPress={() => void copy()}
            />
            <Button
              icon="send"
              title="Abrir en WhatsApp"
              style={{ flexGrow: 1 }}
              onPress={() =>
                void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() =>
                  setError("No se pudo abrir WhatsApp."),
                )
              }
            />
          </View>
        </>
      ) : (
        <Text style={note}>
          Gasta un uso de la IA del mes. El precio y el enlace son los de tu tienda.
        </Text>
      )}
      {notice ? <Text style={note}>{notice}</Text> : null}
    </View>
  );
}
