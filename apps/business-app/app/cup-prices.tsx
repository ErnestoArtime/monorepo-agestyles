import { Button } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

type Row = {
  offer_id: string;
  title: string;
  variant: string | null;
  usd: number | null;
  cup_price: number | null;
};
type Response = { offers: Row[]; can_edit: boolean };

/**
 * «Precios fijos en CUP» (AG-78): a store may fix the CUP price of an item instead of letting
 * it follow `USD × tasa`. The buyer sees it in CUP and pays exactly that for the item.
 */
export default function CupPricesScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [rows, setRows] = useState<Row[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const show = useCallback((response: Response) => {
    setRows(response.offers);
    setCanEdit(response.can_edit);
    setDrafts(
      Object.fromEntries(
        response.offers.map((row) => [row.offer_id, row.cup_price?.toString() ?? ""]),
      ),
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await request<Response>("/vendor/agestyles/cup-prices"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar tus artículos."));
    } finally {
      setLoading(false);
    }
  }, [request, show]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(row: Row) {
    setSaving(row.offer_id);
    setError("");
    try {
      const text = (drafts[row.offer_id] ?? "").trim();
      show(
        await request<Response>("/vendor/agestyles/cup-prices", "POST", {
          offer_id: row.offer_id,
          cup_price: text === "" ? null : text,
        }),
      );
      setNotice(text === "" ? "Precio fijo quitado." : "Precio en CUP guardado.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar el precio."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <OperationList
      title="Precios fijos en CUP"
      subtitle="Fija en pesos el precio de un artículo. Déjalo vacío para que siga la tasa."
      loading={loading && rows.length === 0}
      error={error}
      onRefresh={() => void load()}
    >
      <Stack.Screen options={{ title: "Precios fijos en CUP" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <Section title="Tus artículos">
        {rows.length === 0 ? (
          <Text style={styles.hint}>Todavía no tienes artículos a la venta.</Text>
        ) : (
          rows.map((row) => {
            const changed = (drafts[row.offer_id] ?? "") !== (row.cup_price?.toString() ?? "");
            return (
              <View key={row.offer_id} style={styles.row}>
                <View style={styles.text}>
                  <Text style={styles.label}>{row.title}</Text>
                  <Text style={styles.hint}>
                    {[row.variant, row.usd === null ? null : `${row.usd} USD`]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                <TextInput
                  value={drafts[row.offer_id] ?? ""}
                  editable={canEdit}
                  keyboardType="number-pad"
                  placeholder="Sigue la tasa"
                  placeholderTextColor={theme.muted}
                  accessibilityLabel={`Precio en CUP de ${row.title}`}
                  onChangeText={(value) => setDrafts({ ...drafts, [row.offer_id]: value })}
                  style={styles.input}
                />
                {canEdit && changed ? (
                  <Button
                    title="Guardar"
                    loading={saving === row.offer_id}
                    onPress={() => void save(row)}
                  />
                ) : null}
              </View>
            );
          })
        )}
      </Section>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    row: { padding: 14, gap: 8 },
    text: { gap: 2 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18, padding: 14 },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      maxWidth: 220,
    },
  });
