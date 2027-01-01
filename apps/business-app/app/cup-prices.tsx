import { mediaVariant } from "@agestyles/api-client/media";
import { SearchField } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";
import { amountLabel } from "../lib/amounts";
import { cupChanges, cupGroups, type CupRow } from "../lib/cup-drafts";
import { hasPermission } from "../lib/permissions";
import { managesStore } from "../lib/sections";
import { variantLabel } from "../lib/variants";

type Response = { offers: CupRow[]; can_edit: boolean };

/**
 * «Precios fijos en CUP» (AG-78): a store may fix the CUP price of an item instead of letting
 * it follow `USD × tasa`. The buyer sees it in CUP and pays exactly that for the item.
 */
export default function CupPricesScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, member } = useBusiness();
  const seesPrices = managesStore(member) || hasPermission(member, "offers");
  const [rows, setRows] = useState<CupRow[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  /** Only the fields that were touched. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();

  const show = useCallback((response: Response) => {
    setRows(response.offers);
    setCanEdit(response.can_edit);
    setDrafts({});
  }, []);

  const load = useCallback(async () => {
    // The warehouse does not see prices: the server refuses them too (AG-304).
    if (!seesPrices) return setLoading(false);
    setLoading(true);
    setError("");
    try {
      show(await request<Response>("/vendor/agestyles/cup-prices"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar tus artículos."));
    } finally {
      setLoading(false);
    }
  }, [request, seesPrices, show]);

  useEffect(() => {
    void load();
  }, [load]);

  const changes = cupChanges(rows, drafts);
  const wrong = rows.find(({ offer_id }) =>
    changes.some((change) => change.offer_id === offer_id && change.cup_price === "invalid"),
  );
  const groups = cupGroups(rows, query);

  async function save() {
    setSaving(true);
    setError("");
    try {
      show(
        await request<Response>("/vendor/agestyles/cup-prices", "POST", {
          prices: changes,
        }),
      );
      setNotice(changes.length === 1 ? "Precio guardado." : "Precios guardados.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron guardar los precios."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <OperationList
      title="Precios fijos en CUP"
      subtitle="Fija en pesos el precio de un artículo. Déjalo vacío para que siga la tasa."
      loading={loading && rows.length === 0}
      error={error}
      onRefresh={() => void load()}
      save={
        canEdit
          ? {
              dirty: changes.length > 0,
              saving,
              onSave: () => void save(),
              problem: wrong ? `Revisa el precio de «${wrong.title}».` : undefined,
            }
          : undefined
      }
    >
      <Stack.Screen options={{ title: "Precios fijos en CUP" }} />
      {rows.length && !canEdit ? (
        <Text style={styles.empty}>
          Solo el propietario o la administración de la tienda puede cambiar estos precios.
        </Text>
      ) : null}
      {rows.length ? (
        <SearchField value={query} onChangeText={setQuery} placeholder="Nombre, talla o color" />
      ) : null}
      {!groups.length ? (
        <Text style={styles.empty}>
          {!seesPrices
            ? "Tu rol no permite ver los precios."
            : rows.length
              ? "Ningún artículo coincide con la búsqueda."
              : error
                ? ""
                : "Todavía no tienes artículos a la venta."}
        </Text>
      ) : null}
      {groups.map(({ key, rows: group }) => {
        const [{ title, thumbnail, offer_id: first }] = group;
        const common = drafts[first] ?? group[0].cup_price?.toString() ?? "";
        return (
          <Section key={key} title={title}>
            <View style={styles.group}>
              {thumbnail ? (
                <Image
                  source={{ uri: mediaVariant(thumbnail, 400) }}
                  style={styles.photo}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
              ) : null}
              <View style={styles.rows}>
                {group.map((row) => {
                  const name = variantLabel(row.variant);
                  return (
                    <View key={row.offer_id} style={styles.row}>
                      <Text style={styles.label}>
                        {[name, row.usd === null ? null : amountLabel(row.usd, "usd")]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      <TextInput
                        value={drafts[row.offer_id] ?? row.cup_price?.toString() ?? ""}
                        editable={canEdit && !saving}
                        keyboardType="number-pad"
                        placeholder="Sigue la tasa"
                        placeholderTextColor={theme.placeholderText}
                        accessibilityLabel={`Precio en CUP de ${title}${name ? `, ${name}` : ""}`}
                        onChangeText={(value) =>
                          setDrafts((current) => ({ ...current, [row.offer_id]: value }))
                        }
                        style={styles.input}
                      />
                    </View>
                  );
                })}
                {canEdit && group.length > 1 && common.trim() ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() =>
                      setDrafts((current) => ({
                        ...current,
                        ...Object.fromEntries(group.map(({ offer_id }) => [offer_id, common])),
                      }))
                    }
                    style={styles.same}
                  >
                    <Text style={styles.link}>Poner {common.trim()} CUP en todas</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </Section>
        );
      })}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    empty: { color: theme.muted, fontSize: 14, lineHeight: 20, paddingVertical: 16 },
    group: { flexDirection: "row", gap: 12, padding: 14 },
    photo: { width: 56, height: 68, borderRadius: 8, backgroundColor: theme.background },
    rows: { flex: 1, gap: 10 },
    // Side by side, or one under the other with large text on a narrow phone.
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
    label: { flexGrow: 1, flexBasis: 90, color: theme.text, fontSize: 14, lineHeight: 20 },
    input: { ...theme.field, paddingVertical: 10, flexGrow: 1, flexBasis: 120, maxWidth: 220 },
    same: { minHeight: 44, justifyContent: "center" },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
  });
